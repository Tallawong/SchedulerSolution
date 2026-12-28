using AutoMapper;
using Backend.Interfaces;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Options;
using System;
using System.Collections.Generic;
using System.IO;
using System.Threading.Tasks;
using WebApi.Entities;
using WebApi.Helpers;
using WebApi.Models.Accounts;

namespace WebApi.Controllers
{
    public class UserFriendlyException : Exception
    {
        public UserFriendlyException(string message) : base(message) { }
        public UserFriendlyException(string message, Exception innerException) : base(message, innerException) { }
    }

    [ApiController]
    [Route("[controller]")]
    public class AccountsController : BaseController
    {
        private readonly ILogger<AccountsController> log;

        private readonly IAccountService _accountService;
        private readonly IMapper _mapper;
        private readonly AppSettings _appSettings;

        private Microsoft.AspNetCore.Hosting.IWebHostEnvironment _hostingEnvironment;

        public AccountsController(
            IAccountService accountService,
            IMapper mapper,
            IOptions<AppSettings> appSettings,
            Microsoft.AspNetCore.Hosting.IWebHostEnvironment hostingEnvironment,
            ILogger<AccountsController> logger)
        {
            log = logger;
            _accountService = accountService;
            _mapper = mapper;
            _appSettings = appSettings.Value;
            _hostingEnvironment = hostingEnvironment;
        }


        [HttpPost("authenticate")]
        public ActionResult<AuthenticateResponse> Authenticate(AuthenticateRequest model)
        {
            try
            {
                log.LogInformation("Authenticating user {0} for ipaddress: {1}", model.Email, ipAddress());
                var response = _accountService.Authenticate(model, ipAddress());
                setTokenCookie(response.RefreshToken);

                return Ok(response);
            }
            catch (AppException ex)
            {
                return BadRequest(ex.Message);
            }
            catch (Exception ex)
            {
                log.LogError(ex, "Unexpected error during authentication.");
                return StatusCode(StatusCodes.Status500InternalServerError, new { message = "Unable to sign in right now. Please try again later." });
            }
        }

        [HttpPost("authenticate-mfa")]
        public async Task<ActionResult<MfaResponse>> AuthenticateWithMfa(AuthenticateRequest model)
        {
            try
            {
                log.LogInformation("Authenticating user with MFA {0} for ipaddress: {1}",
                    model.Email,
                    ipAddress());

                var response = await _accountService.AuthenticateWithMfaAsync(model, ipAddress());

                if (response.MfaRequired)
                {
                    log.LogInformation("MFA required for user {0}", model.Email);
                }
                else
                {
                    // MFA not enabled, return tokens directly
                    // Note: This path is less common - typically you'd use /authenticate endpoint if MFA is not enabled
                    log.LogInformation("MFA not required for user {0}", model.Email);
                    setTokenCookie(response.RefreshToken);
                }

                return Ok(response);
            }
            catch (Exception ex)
            {
                log.LogError(ex, $"Error in AuthenticateWithMfa for {model.Email}");
                return BadRequest(new { message = ex.Message });
            }
        }

        [HttpPost("verify-mfa", Name = "verifyMfa")]
        public async Task<IActionResult> VerifyMfa(VerifyMfaRequest model)
        {
            try
            {
                log.LogInformation("Verifying MFA for user {0}", model.Email);

                var response = await _accountService.VerifyMfaAsync(model, ipAddress());
                setTokenCookie(response.RefreshToken);

                log.LogInformation("MFA verification successful for user {0}", model.Email);
                return Ok(response);
            }
            catch (Exception ex)
            {
                log.LogError(ex, $"Error in VerifyMfa for {model.Email}");
                return BadRequest(new { message = ex.Message });
            }
        }


        [HttpPost("refresh-token")]
        public ActionResult<AuthenticateResponse> RefreshToken()
        {
            try
            {
                var refreshToken = Request.Cookies["refreshToken"];

                var response = _accountService.RefreshToken(refreshToken, ipAddress());
                setTokenCookie(response.RefreshToken);

                return Ok(response);
            }
            catch (Exception ex)
            {
                return BadRequest(ex.Message);
            }
        }

        [Authorize]
        [HttpPost("revoke-token")]
        public IActionResult RevokeToken(RevokeTokenRequest model)
        {
            var refreshToken = Request.Cookies["refreshToken"];

            // accept token from request body or cookie
            var token = model.Token ?? Request.Cookies["refreshToken"];

            if (string.IsNullOrEmpty(token))
                return BadRequest(new { message = "Token is required" });

            // users can revoke their own tokens and admins can revoke any tokens
            if (!Account.OwnsToken(token) && Account.Role != Role.Admin)
                return Unauthorized(new { message = "Unauthorized" });

            _accountService.RevokeToken(token, ipAddress());
            return Ok(new { message = "Token revoked" });
        }

        [HttpPost("register")]
        public IActionResult Register(RegisterRequest model)
        {
            var result = _accountService.Register(model, Request.Headers["origin"]);
            if (result.Succeeded)
            {
                return Ok(new { message = "Registration successful, please check your email for verification instructions" });
            }
            else
            {
                return BadRequest(result.ToString());
            }
        }
        [Authorize(Role.Admin, Role.User)]
        [HttpPost]
        public ActionResult<AccountResponse> Create(CreateRequest model)
        {
            try
            {
                if (model.SpouseAccountId != null && Account.Role != Role.Admin)
                    return Unauthorized(new { message = "Unauthorized" });

                AccountResponse response = _accountService.Create(model);
                return Ok(response);
            }
            catch (AppException ex)
            {
                return BadRequest(ex.Message);
            }
            catch (Exception ex)
            {
                log.LogError(ex, "Unexpected error creating an account");
                return StatusCode(StatusCodes.Status500InternalServerError, "Unable to create the account.");
            }

        }

        [Authorize]
        [HttpPut("{id}")]
        public ActionResult<AccountResponse> Update(string id, AccountRequest model)
        {
            if (model.SpouseAccountIdSpecified && Account.Role != Role.Admin)
                return Unauthorized(new { message = "Unauthorized" });

            // users can update their own account and admins can update any account
            if (id != Account.Id && Account.Role != Role.Admin)
                return Unauthorized(new { message = "Unauthorized" });

            // only admins can update role
            if (Account.Role != Role.Admin)
                model.Role = null;

            try
            {
                var result = _accountService.Update(id, model);
                return result.Status switch
                {
                    AccountUpdateStatus.Success => Ok(result.Account),
                    AccountUpdateStatus.NotFound => NotFound(new { message = result.Message }),
                    AccountUpdateStatus.ValidationError => BadRequest(new { message = result.Message }),
                    _ => throw new InvalidOperationException("Unknown account update status")
                };
            }
            catch (Exception ex)
            {
                log.LogError(ex, "Unexpected error updating an account");
                return StatusCode(StatusCodes.Status500InternalServerError, new { message = "Unable to update the account." });
            }
        }

        [Authorize]
        [HttpPost("{id}/enable-mfa")]
        public async Task<IActionResult> EnableMfa(string id, [FromBody] EnableMfaRequest model)
        {
            try
            {
                // users can enable MFA for their own account only
                if (id != Account.Id)
                    return Unauthorized(new { message = "Unauthorized" });

                await _accountService.EnableMfaAsync(id, model.PhoneNumber);

                log.LogInformation("MFA enabled for user {0}", id);
                return Ok(new { message = "MFA enabled successfully. You will receive SMS verification codes for future logins." });
            }
            catch (Exception ex)
            {
                log.LogError(ex, $"Error enabling MFA for user {id}");
                return BadRequest(new { message = ex.Message });
            }
        }

        [Authorize]
        [HttpPost("{id}/disable-mfa")]
        public async Task<IActionResult> DisableMfa(string id)
        {
            try
            {
                // users can disable MFA for their own account only
                if (id != Account.Id)
                    return Unauthorized(new { message = "Unauthorized" });

                await _accountService.DisableMfaAsync(id);

                log.LogInformation("MFA disabled for user {0}", id);
                return Ok(new { message = "MFA disabled successfully." });
            }
            catch (Exception ex)
            {
                log.LogError(ex, $"Error disabling MFA for user {id}");
                return BadRequest(new { message = ex.Message });
            }
        }

        [Authorize]
        [HttpGet("{id}/mfa-status")]
        public IActionResult GetMfaStatus(string id)
        {
            try
            {
                // users can check their own MFA status only
                if (id != Account.Id && Account.Role != Role.Admin)
                    return Unauthorized(new { message = "Unauthorized" });

                var mfaEnabled = _accountService.IsMfaEnabled(id);

                return Ok(new { mfaEnabled = mfaEnabled });
            }
            catch (Exception ex)
            {
                log.LogError(ex, $"Error getting MFA status for user {id}");
                return BadRequest(new { message = ex.Message });
            }
        }

        [HttpPost("verify-")]
        public IActionResult VerifyEmail(VerifyEmailRequest model)
        {
            //log.LogInformation("VerifyEmail before calling Parse");
            //DateTime dateTime = DateTime.Parse(model.Dob);
            _accountService.VerifyEmail(model/*model.Token, dateTime*/);
            return Ok(new { message = "Verification successful, you can now login" });
        }

        [HttpPost("forgot-password")]
        public IActionResult ForgotPassword(ForgotPasswordRequest model)
        {
            _accountService.ForgotPassword(model, Request.Headers["origin"]);
            return Ok(new { message = "Please check your email for password reset instructions" });
        }

        [HttpPost("validate-reset-token")]
        public IActionResult ValidateResetToken(ValidateResetTokenRequest model)
        {

            _accountService.ValidateResetToken(model);
            return Ok(new { message = "Token is valid" });
        }

        [HttpPost("reset-password")]
        public IActionResult ResetPassword(ResetPasswordRequest model)
        {
            _accountService.ResetPassword(model);
            return Ok(new { message = "Password reset successful, you can now login" });
        }

        [Authorize(Role.Admin)]
        [HttpGet]
        public ActionResult<IEnumerable<AccountResponse>> GetAll()
        {
            var accounts = _accountService.GetAll();


            return Ok(accounts);
        }

        [Authorize(Role.Admin)]
        [HttpPost("accounts-by-date")]
        public ActionResult<IEnumerable<AccountResponse>> GetAccountsForDateAndTask(AccountsByDateAndTaskDTO accountsByDateAndTaskDTO)
        {
            var accounts = _accountService.GetAccountsForDateAndTask(accountsByDateAndTaskDTO);
            return Ok(accounts);
        }

        [Authorize]
        [HttpGet("{id}")]
        public ActionResult<AccountResponse> GetById(string id)
        {
            var account = _accountService.GetById(id);
            // users can get their own account and admins can get any account
            if (id != Account.Id && Account.Role != Role.Admin)
            {
                log.LogError("User Id:{0} First Name:{1} Last Name:{2} e-mail:{3} tried to get the info about \n " +
                    "Id:{4} First Name:{5} Last Name:{6} e-mail:{7}",
                    Account.Id,
                    Account.FirstName,
                    Account.LastName,
                    Account.Email,

                    id,
                    account.FirstName,
                    account.LastName,
                    account.Email
                    );

                return Unauthorized(new { message = "Unauthorized. Needs an Administrator's attention" });
            }

            return Ok(account);
        }

        [Authorize]
        [HttpGet("all-dates")]
        public ActionResult<ScheduleDateTimeResponse> GetAllDates()
        {
            var dates = _accountService.GetAllDates();
            return Ok(dates);
        }

        [HttpGet("teams-for-date/{date}")]
        public ActionResult<DateFunctionTeamResponse> GetTeamsByFunctionForDate(string date)
        {
            var users = _accountService.GetTeamsByFunctionForDate(date);
            return Ok(users);
        }

        [Authorize]
        [HttpPut("add-schedule/{id}")]
        public ActionResult<AccountResponse> AddSchedule(string id, UpdateScheduleRequest schedule)
        {
            try
            {
                // users can update their own account and admins can update any account
                if (id != Account.Id && Account.Role != Role.Admin)
                    return Unauthorized(new { message = "Unauthorized" });

                var account = _accountService.AddSchedule(id, schedule);
                return Ok(account);
            }
            catch (System.Exception ex)
            {
                return BadRequest(ex.Message);
            }
        }

        [Authorize]
        [HttpPost("update-schedule/{id}")]
        public ActionResult<AccountResponse> UpdateSchedule(string id, UpdateScheduleRequest schedule)
        {
            // users can update their own account and admins can update any account
            if (id != Account.Id && Account.Role != Role.Admin)
                return Unauthorized(new { message = "Unauthorized" });

            var account = _accountService.UpdateSchedule(id, schedule);
            return Ok(account);
        }

        [Authorize]
        [HttpGet("get-schedule/{dateStr}")]
        public ActionResult<IEnumerable<AccountResponse>> GetSchedules4Date(string dateStr)
        {
            // users can update their own account and admins can update any account
            if (Account.Role != Role.Admin)
                return Unauthorized(new { message = "Unauthorized" });

            var account = _accountService.GetSchedules4Date(dateStr);
            return Ok(account);
        }

        [Authorize]
        [HttpDelete("delete-schedules_4_date/{dateStr}")]
        public IActionResult DeleteSchedules4Date(string dateStr)
        {
            // users can update their own account and admins can update any account
            if (Account.Role != Role.Admin)
                return Unauthorized(new { message = "Unauthorized" });

            _accountService.DeleteSchedules4Date(dateStr);
            return Ok();
        }

        [Authorize]
        [HttpPost("delete-schedule/{id}")]
        public ActionResult<AccountResponse> DeleteSchedule(string id, UpdateScheduleRequest schedule)
        {
            // users can update their own account and admins can update any account
            if (id != Account.Id && Account.Role != Role.Admin)
                return Unauthorized(new { message = "Unauthorized" });

            var account = _accountService.DeleteSchedule(id, schedule);
            return Ok(account);
        }
        [Authorize]
        [HttpDelete("delete-all-schedules")]
        public ActionResult<IEnumerable<ScheduleDateTimeResponse>> DeleteAllSchedules()
        {
            try
            {
                var accounts = _accountService.DeleteAllSchedules();
                return Ok(accounts);
            }
            catch (System.Exception ex)
            {
                return BadRequest(ex.Message);
            }
        }

        [Authorize]
        [HttpPut("add-function/{id}")]
        public ActionResult<AccountResponse> AddFunction(string id, AgentTask function)
        {
            // users can update their own account and admins can update any account
            if (id != Account.Id && Account.Role != Role.Admin)
                return Unauthorized(new { message = "Unauthorized" });

            var account = _accountService.AddFunction(id, function);
            return Ok(account);
        }

        [Authorize]
        [HttpPut("test-add-function/{id}")]
        public ActionResult<Account[]> TestAddFunction(string id, AgentTask function)
        {
            // users can update their own account and admins can update any account
            if (id != Account.Id && Account.Role != Role.Admin)
                return Unauthorized(new { message = "Unauthorized" });

            var account = _accountService.TestAddFunction(id, function);
            return Ok(account);
        }

        [Authorize]
        [HttpPost("delete-function/{id}")]
        public ActionResult<AccountResponse> DeleteFunction(string id, AgentTask function)
        {
            // users can update their own account and admins can update any account
            if (id != Account.Id && Account.Role != Role.Admin)
                return Unauthorized(new { message = "Unauthorized" });

            var (account, message) = _accountService.DeleteFunction(id, function);
            if (account == null)
            {
                return BadRequest(message);
            }
            return Ok(account);
        }

        [Authorize]
        [HttpPost("move-schedule-to-pool/{id}")]
        public ActionResult<AccountResponse> MoveSchedule2Pool(string id, UpdateScheduleRequest scheduleReq)
        {
            // users can update their own account and admins can update any account
            if (id != Account.Id && Account.Role != Role.Admin)
                return Unauthorized(new { message = "Unauthorized" });

            var pool = _accountService.MoveSchedule2Pool(id, scheduleReq);
            return Ok(pool);
        }

        [Authorize]
        [HttpPost("get-schedule-from-pool/{id}")]
        public ActionResult<AccountResponse> GetScheduleFromPool(string id, UpdateScheduleRequest scheduleReq)
        {
            // users can update their own account and admins can update any account
            if (id != Account.Id && Account.Role != Role.Admin)
                return Unauthorized(new { message = "Unauthorized" });

            var account = _accountService.GetScheduleFromPool(id, scheduleReq);
            if (account == null)
            {
                return NotFound();
            }

            return Ok(account);
        }

        [Authorize]
        [HttpPost("remove-pool-element/{id}/{email}/{userFunction}")]
        public ActionResult<SchedulePoolElementsResponse> RemovePoolElement(int id, string email, string userFunction)
        {
            var dates = _accountService.RemoveFromPool(id, email, userFunction);
            return Ok(dates);
        }

        [Authorize]
        [HttpGet("available_pool-elements-for-account/{id}")]
        public ActionResult<SchedulePoolElementsResponse> GetAvailablePoolElementsForAccount(string id)
        {
            var dates = _accountService.GetAvailablePoolElementsForAccount(id);
            return Ok(dates);
        }

        [Authorize]
        [HttpGet("all-available-pool-elements")]
        public ActionResult<SchedulePoolElementsResponse> GetAllAvailablePoolElements()
        {
            var dates = _accountService.GetAllAvailablePoolElements();
            return Ok(dates);
        }


        [Authorize]
        [HttpDelete("{id}")]
        public IActionResult Delete(string id)
        {
            // users can delete their own account and admins can delete any account
            if (id != Account.Id && Account.Role != Role.Admin)
                return Unauthorized(new { message = "Unauthorized" });

            _accountService.Delete(id, deleteDescendants: Account.Role == Role.Admin);
            return Ok(new { message = "Account deleted successfully" });
        }

        [Authorize]
        [HttpGet("get-all-agent-task-configs")]
        public ActionResult<List<AgentTaskConfig>> GetAllAgentTaskConfigs()
        {
            try
            {
                return _accountService.GetAllAgentTaskConfigs();
            }
            catch (System.Exception ex)
            {
                return BadRequest(ex.Message);
            }
        }

        [Authorize]
        [HttpPut("create-agent-task-config/{id}")]
        public ActionResult<AgentTaskConfig[]> UpdateAgentTaskConfig(string id, UpdateAgentTaskConfigRequest agentTaskConfigReq)
        {
            try
            {
                var result = _accountService.UpdateAgentTaskConfig(id, agentTaskConfigReq);
                return Ok(result);
            }
            catch (System.Exception ex)
            {
                return BadRequest(ex.Message);
            }
        }

        [Authorize]
        [HttpDelete("delete-agent-task-config/{id}")]
        public IActionResult DeleteAgentTaskConfig(string id)
        {
            try
            {
                _accountService.DeleteAgentTaskConfig(id);
                return Ok();
            }
            catch (System.Exception ex)
            {
                return BadRequest(ex.Message);
            }
        }
        [Authorize]
        [HttpDelete("delete-all-agent-task-configs")]
        public IActionResult DeleteAllAgentTaskConfigs()
        {
            try
            {
                _accountService.DeleteAllAgentTaskConfigs();
                return Ok();
            }
            catch (System.Exception ex)
            {
                return BadRequest(ex.Message);
            }
        }

        [Authorize(Role.Admin)]
        [HttpPost("upload-accounts"), DisableRequestSizeLimit]
        public ActionResult UploadAccounts()
        {
            try
            {
                var file = Request.Form.Files[0];
                var useTestPassword = string.Equals(Request.Form["useTestPassword"].ToString(), "true", StringComparison.OrdinalIgnoreCase);
                if (file.Length > 0)
                    ProcessUploadedWorkbook(file, path => _accountService.UploadUserAccounts(path, useTestPassword));
                return Ok();
            }
            catch (System.Exception ex)
            {
                return BadRequest(ex.Message);
            }
        }

        [Authorize]
        [HttpPost("upload-timeslots"), DisableRequestSizeLimit]
        public ActionResult UploadTimeSlots()
        {
            try
            {
                var file = Request.Form.Files[0];
                if (file.Length > 0)
                    ProcessUploadedWorkbook(file, _accountService.ImportTimeSlotsTasks);
                return Ok();
            }
            catch (System.Exception ex)
            {
                return BadRequest(ex.Message);
            }
        }

        private void ProcessUploadedWorkbook(IFormFile file, Action<string> import)
        {
            var directory = Path.Combine(_hostingEnvironment.ContentRootPath, "Upload");
            Directory.CreateDirectory(directory);
            var path = Path.Combine(directory, $"import-{Guid.NewGuid():N}.xlsx");
            var created = false;
            try
            {
                using (var stream = new FileStream(path, FileMode.CreateNew, FileAccess.Write, FileShare.None))
                {
                    created = true;
                    file.CopyTo(stream);
                }
                import(path);
            }
            finally
            {
                if (created)
                {
                    try
                    {
                        System.IO.File.Delete(path);
                    }
                    catch (IOException ex)
                    {
                        log.LogWarning(ex, "Unable to remove temporary import workbook {Path}", path);
                    }
                    catch (UnauthorizedAccessException ex)
                    {
                        log.LogWarning(ex, "Unable to remove temporary import workbook {Path}", path);
                    }
                }
            }
        }

        [Authorize]
        [HttpGet("timeslots-tasks"), DisableRequestSizeLimit]
        public ActionResult<TimeSlotTasks[]> GetTimeSlotsTasks()
        {
            try
            {
                var retVal = _accountService.GetTimeSlotsTasks();
                return Ok(retVal);
            }
            catch (System.Exception ex)
            {
                return BadRequest(ex.Message);
            }
        }

        [Authorize]
        [HttpPut("timeslots-tasks")]
        public ActionResult<TimeSlotTasks[]> SetTimeSlotsTasks(TimeSlotTasks tasks)
        {
            try
            {
                var retVal = _accountService.SetTimeSlotsTasks(tasks);
                return Ok(retVal);
            }
            catch (System.Exception ex)
            {
                return BadRequest(ex.Message);
            }
        }

        [Authorize]
        [HttpPost("timeslots-tasks/weekends/{year:int}")]
        public ActionResult<TimeSlotTasks[]> GenerateWeekendTimeSlots(int year)
        {
            if (year < 1 || year > 9999)
                return BadRequest("Year must be between 1 and 9999.");
            try
            {
                return Ok(_accountService.GenerateWeekendTimeSlots(year));
            }
            catch (Exception ex)
            {
                log.LogError(ex, "Unable to generate weekend time slots for {Year}", year);
                return BadRequest("Unable to generate weekend time slots.");
            }
        }

        [Authorize]
        [HttpPost("timeslots-tasks")]
        public ActionResult<Boolean> DeleteTimeSlotsTasks(TimeSlotTasks tasks)
        {
            try
            {

                var retVal = _accountService.DeleteTimeSlotsTasks(tasks);
                return Ok(retVal);
            }
            catch (System.Exception ex)
            {
                return BadRequest(ex.Message);
            }
        }

        [Authorize]
        [HttpDelete("timeslots-tasks")]
        public IActionResult DeleteAllTimeSlots()
        {
            try
            {
                if (!_accountService.DeleteAllTimeSlots())
                    return BadRequest("Unable to delete all time slots.");
                return NoContent();
            }
            catch (Exception ex)
            {
                log.LogError(ex, "Unable to delete all time slots");
                return BadRequest("Unable to delete all time slots.");
            }
        }

        [Authorize]
        [HttpPost("generate-schedules")]
        public ActionResult<Boolean> GenerateSchedules()
        {
            try
            {
                var retVal = _accountService.GenerateSchedules();
                return Ok(retVal);
            }
            catch (System.Exception ex)
            {
                return BadRequest(ex.Message);
            }
        }

        [Authorize]
        [HttpGet("download-schedules-file"), DisableRequestSizeLimit]
        public ActionResult DownloadSchedules()
        {
            try
            {
                Byte[] bytes = _accountService.DownloadSchedules();
                return File(bytes, "application/pdf");
            }
            catch (System.Exception ex)
            {
                return BadRequest(ex.Message);
            }
        }

        [Authorize(Role.Admin)]
        [HttpDelete("delete-all-user-accounts")]
        public ActionResult<IEnumerable<AccountResponse>> DeleteAllUserAccounts()
        {
            try
            {
                var accounts = _accountService.DeleteAllUserAccounts();
                return Ok(accounts);
            }
            catch (System.Exception ex)
            {
                return BadRequest(ex.Message);
            }
        }
        [Authorize]
        [HttpGet("auto-email")]
        public ActionResult<Boolean> GetAutoEmail()
        {
            return Ok(_accountService.GetAutoEmail());
        }

        [Authorize]
        [HttpPut("auto-email")]
        public ActionResult<Boolean> SetAutoEmail([FromBody] Boolean autoEmail)
        {
            return Ok(_accountService.SetAutoEmail(autoEmail));
        }

        // helper methods

        private void setTokenCookie(string token)
        {
            var cookieOptions = new CookieOptions
            {
                HttpOnly = true,
                Expires = DateTime.UtcNow.AddDays(7),
                Secure = true,
                SameSite = SameSiteMode.None

            };
            Response.Cookies.Append("refreshToken", token, cookieOptions);
        }

        private string ipAddress()
        {
            if (Request.Headers.ContainsKey("X-Forwarded-For"))
                return Request.Headers["X-Forwarded-For"];
            else
                return HttpContext.Connection.RemoteIpAddress.MapToIPv4().ToString();
        }
    }
}
