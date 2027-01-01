using Aspose.Cells;
using AutoMapper;
using Backend.Interfaces;
using Backend.Services;
using CliWrap;
using iText.Kernel.Colors;
using iText.Kernel.Font;
using iText.Kernel.Geom;
using iText.Kernel.Pdf;
using iText.Layout;
using iText.Layout.Element;
using iText.Layout.Properties;
using Microsoft.Extensions.Logging;
using Microsoft.AspNetCore.Identity;
using Microsoft.AspNetCore.SignalR;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Storage;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.Options;
using Microsoft.IdentityModel.Tokens;
using System;
using System.Collections;
using System.Collections.Generic;
using System.Data;
using System.Diagnostics;
using System.Globalization;
using System.IdentityModel.Tokens.Jwt;
using System.IO;
using System.Linq;
using System.Net.Mail;
using System.Runtime.ExceptionServices;
using System.Security.Claims;
using System.Security.Cryptography;
using System.Text;
using System.Threading;
using System.Threading.Tasks;
using WebApi.Entities;
using WebApi.Helpers;
using WebApi.Hub;
using WebApi.Models.Accounts;
using BC = BCrypt.Net.BCrypt;
using Table = iText.Layout.Element.Table;
using Text = iText.Layout.Element.Text;
using User = WebApi.Entities.User;
using Backend.Helpers;

namespace WebApi.Services
{
    public class AccountService : IAccountService
    {
        public static TimeSpan THREE_DAYS_TIMEOUT = new TimeSpan(3, 0, 0, 0);   // Three days time span
        public static TimeSpan WEEK_TIMEOUT = new TimeSpan(7, 0, 0, 0);         // Week time span
        public static readonly SemaphoreSlim semaphoreObject = new SemaphoreSlim(1, 1);

        public AccountService(
            DataContext context,
            IMapper mapper,
            IOptions<AppSettings> appSettings,
            IEmailService emailService,
            IMfaService mfaService,
            IHubContext<MessageHub, IMessageHubClient> hubContext,
            UserManager<Account> userManager,
            IConfiguration configuration,
            IUserStore<Account> userStore,
            Microsoft.AspNetCore.Hosting.IWebHostEnvironment hostingEnvironment,
            ILogger<AccountService> logger
            )
        {
            log = logger;
            _context = context;
            _mapper = mapper;
            _appSettings = appSettings.Value;
            _emailService = emailService;
            _mfaService = mfaService;
            _hubContext = hubContext;
            _configuration = configuration;

            _userManager = userManager;
            _userStore = userStore;
            _emailStore = (IUserEmailStore<Account>)_userStore;
            _hostingEnvironment = hostingEnvironment;
        }

        public static int CompareScheduleDateTime(ScheduleDateTime x, ScheduleDateTime y)
        {
            if (x == null)
                return -1;
            if (y == null)
                return 1;
            var date1 = DateTime.ParseExact(x.Date, ConstantsDefined.DateTimeFormat, CultureInfo.InvariantCulture);
            var date2 = DateTime.ParseExact(y.Date, ConstantsDefined.DateTimeFormat, CultureInfo.InvariantCulture);

            return date1.CompareTo(date2);
        }

        public AuthenticateResponse Authenticate(AuthenticateRequest model, string ipAddress)
        {
            log.LogInformation("Authenticate before locking");
            semaphoreObject.Wait();
            using (IDbContextTransaction transaction = _context.Database.BeginTransaction())
            {
                try
                {
                    var account = _context.Accounts
                        .Include(x => x.RefreshTokens)
                        .Where(x => x.Email == model.Email)
                        .AsEnumerable()
                        .SingleOrDefault(x =>
                        {
                            return x.DOB == model.Dob;
                        });

                    if (account == null || !account.IsVerified || !BC.Verify(model.Password, account.PasswordHash))
                        throw new AppException("Email, DOB or password is incorrect");

                    // authentication successful so generate jwt and refresh tokens
                    var jwtToken = generateJwtToken(account);

                    var refreshToken = generateRefreshToken(ipAddress);
                    account.RefreshTokens.Add(refreshToken);

                    // remove old refresh tokens from account
                    removeOldRefreshTokens(account);

                    // save changes to db
                    _context.Update(account);
                    _context.SaveChanges();

                    var response = _mapper.Map<AuthenticateResponse>(account);
                    response.JwtToken = jwtToken;
                    response.RefreshToken = refreshToken.Token;

                    transaction.Commit();
                    return response;
                }
                catch (Exception ex)
                {
                    transaction.Rollback();
                    Console.WriteLine(Thread.CurrentThread.Name + "Error occurred.");
                    log.LogError(ex, Thread.CurrentThread.Name + "Error occurred in Authenticate:");
                    ExceptionDispatchInfo.Throw(ex);
                    throw;
                }
                finally
                {
                    semaphoreObject.Release();
                    log.LogInformation("Authenticate after locking");
                }
            }
        }

        public AuthenticateResponse RefreshToken(string token, string ipAddress)
        {
            log.LogInformation("RefreshToken before locking");
            semaphoreObject.Wait();

            using (IDbContextTransaction transaction = _context.Database.BeginTransaction())
            {
                try
                {
                    var (refreshToken, account) = getRefreshToken(token);

                    // replace old refresh token with a new one and save
                    var newRefreshToken = generateRefreshToken(ipAddress);
                    refreshToken.Revoked = DateTime.UtcNow;
                    refreshToken.RevokedByIp = ipAddress;
                    refreshToken.ReplacedByToken = newRefreshToken.Token;
                    account.RefreshTokens.Add(newRefreshToken);

                    removeOldRefreshTokens(account);

                    _context.Update(account);
                    _context.SaveChanges();

                    // generate new jwt
                    var jwtToken = generateJwtToken(account);

                    var response = _mapper.Map<AuthenticateResponse>(account);
                    response.JwtToken = jwtToken;
                    response.RefreshToken = newRefreshToken.Token;

                    transaction.Commit();
                    return response;
                }
                catch (Exception ex)
                {
                    transaction.Rollback();
                    Console.WriteLine(Thread.CurrentThread.Name + "Error occurred.");
                    log.LogError(ex, Thread.CurrentThread.Name + "Error occurred in RefreshToken:");
                    ExceptionDispatchInfo.Throw(ex);
                    throw;
                }
                finally
                {
                    semaphoreObject.Release();
                    log.LogInformation("RefreshToken after locking");
                }
            }
        }

        public void RevokeToken(string token, string ipAddress)
        {
            log.LogInformation("RevokeToken before locking");
            semaphoreObject.Wait();

            using (IDbContextTransaction transaction = _context.Database.BeginTransaction())
            {
                try
                {
                    var (refreshToken, account) = getRefreshToken(token);

                    // revoke token and save
                    refreshToken.Revoked = DateTime.UtcNow;
                    refreshToken.RevokedByIp = ipAddress;
                    _context.Update(account);
                    _context.SaveChanges();
                    transaction.Commit();
                }
                catch (Exception ex)
                {
                    transaction.Rollback();
                    Console.WriteLine(Thread.CurrentThread.Name + "Error occurred.");
                    log.LogError(ex, Thread.CurrentThread.Name + "Error occurred in RevokeToken:");
                    ExceptionDispatchInfo.Throw(ex);
                }
                finally
                {
                    semaphoreObject.Release();
                    log.LogInformation("RevokeToken after locking");
                }
            }
        }

        public IdentityResult Register(RegisterRequest model, string origin)
        {
            log.LogInformation("Register before locking");
            semaphoreObject.Wait();

            using (IDbContextTransaction transaction = _context.Database.BeginTransaction())
            {
                try
                {
                    // validate
                    Account user;
                    if (EmailExists(model.Email))
                    {
                        // send already registered error in email to prevent account enumeration
                        SendAlreadyRegisteredEmail(model.Email, origin).GetAwaiter().GetResult();
                        //var claims = new List<Claim>();
                        //claims.Add(new Claim("DOB", account.DOB));
                        //claims.Add(new Claim(ClaimTypes.Email, account.Email));
                        //var id = new ClaimsIdentity(claims, DefaultAuthenticationTypes.ApplicationCookie);
                        //var principal = new ClaimsPrincipal(new ClaimsIdentity(null, "Basic"));
                        //var result = await _userManager.GetUserAsync(user, model.Password);
                        transaction.Commit();
                        return IdentityResult.Success;
                    }


                    //var user1 = Activator.CreateInstance<Account>();

                    // map model to new account object
                    user = _mapper.Map<Account>(model);

                    //await _userStore.SetUserNameAsync(user, model.Email.Split('@')[0], CancellationToken.None);
                    //await _emailStore.SetEmailAsync(user, model.Email, CancellationToken.None);

                    var isFirstAccount = _context.Accounts.Count() == 0;
                    user.Role = isFirstAccount ? Role.Admin : Role.User;
                    user.Created = DateTime.UtcNow;
                    user.VerificationToken = randomTokenString();

                    // hash password
                    user.PasswordHash = BC.HashPassword(model.Password, 12);

                    var result = _userManager.CreateAsync(user).GetAwaiter().GetResult();
                    Debug.Assert(result != null && IdentityResult.Success.Succeeded == result.Succeeded);
                    if (result.Succeeded)
                    {
                        // send email
                        SendVerificationEmail(user, origin).GetAwaiter().GetResult();
                    }
                    transaction.Commit();
                    log.LogWarning("Registration successful for = '{0}' ", model.Email);
                    return result;


                    /*
                    // map model to new account object
                    var account = _mapper.Map<Account>(model);

                    // first registered account is an admin
                    var isFirstAccount = _context.Accounts.Count() == 0;
                    account.Role = isFirstAccount ? Role.Admin : Role.User;
                    account.Created = DateTime.UtcNow;
                    account.VerificationToken = randomTokenString();

                    // hash password
                    account.PasswordHash = BC.HashPassword(model.Password);

                    // save account
                    _context.Accounts.Add(account);
                    _context.SaveChanges();

                    // send email
                    sendVerificationEmail(account, origin);
                    

                    transaction.Commit();
                    log.LogWarning("Registration successful for = {0} ", model.Email);
                    return IdentityResult.Success;
                    */
                }
                catch (Exception ex)
                {
                    transaction.Rollback();
                    Console.WriteLine(Thread.CurrentThread.Name + "Error occurred.");
                    log.LogError(ex, Thread.CurrentThread.Name + "Error occurred in Register:");
                    ExceptionDispatchInfo.Throw(ex);
                    throw;
                }
                finally
                {
                    semaphoreObject.Release();
                    log.LogInformation("Register after locking");
                }
            }
        }

        public AccountResponse Create(CreateRequest model)
        {
            log.LogInformation("Create before locking");
            semaphoreObject.Wait();

            IDbContextTransaction transaction;
            try { transaction = _context.Database.BeginTransaction(); }
            catch { semaphoreObject.Release(); throw; }
            using (transaction)
            {
                try
                {
                    // validate
                    if (model.ParentAccountId != null && !_context.Accounts.Any(x => x.Id == model.ParentAccountId))
                        throw new AppException("Parent account does not exist");
                    if (model.SpouseAccountId != null)
                    {
                        var spouseError = ValidateSpouseAccount(model.SpouseAccountId);
                        if (spouseError != null)
                            throw new AppException(spouseError);
                    }
                    var duplicateError = ValidateAccountEmail(model.Email, model.Dob, parentId: model.ParentAccountId, spouseId: model.SpouseAccountId);
                    if (duplicateError != null)
                        throw new AppException(duplicateError);

                    // map model to new account object
                    var account = _mapper.Map<Account>(model);
                    account.SpouseAccountId = null;
                    account.Created = DateTime.UtcNow;
                    account.Verified = DateTime.UtcNow;

                    // hash password
                    account.PasswordHash = BC.HashPassword(model.Password);

                    // save account
                    //_context.Accounts.Add(account);
                    //_context.SaveChanges();
                    var result = _userManager.CreateAsync(account).GetAwaiter().GetResult();
                    if (!result.Succeeded)
                        throw new AppException(string.Join("; ", result.Errors.Select(error => error.Description)));

                    if (model.SpouseAccountId != null)
                    {
                        SetSpouse(account, model.SpouseAccountId);
                        _context.SaveChanges();
                    }

                    AccountResponse response = _mapper.Map<AccountResponse>(account);
                    transaction.Commit();

                    return response;
                }
                catch (Exception ex)
                {
                    transaction.Rollback();
                    Console.WriteLine(Thread.CurrentThread.Name + "Error occurred.");
                    log.LogError(ex, Thread.CurrentThread.Name + "Error occurred in Create:");
                    ExceptionDispatchInfo.Throw(ex);
                    throw;
                }
                finally
                {
                    semaphoreObject.Release();
                    log.LogInformation("Create after locking");
                }
            }
        }

        public AccountUpdateResult Update(string id, AccountRequest model)
        {
            log.LogInformation("Update before locking"); ;
            semaphoreObject.Wait();

            IDbContextTransaction transaction;
            try { transaction = _context.Database.BeginTransaction(); }
            catch { semaphoreObject.Release(); throw; }
            using (transaction)
            {
                try
                {
                    var account = _context.Accounts.Include(x => x.RefreshTokens).Include(x => x.Schedules)
                        .Include(x => x.UserFunctions).SingleOrDefault(x => x.Id == id);
                    if (account == null)
                    {
                        transaction.Rollback();
                        return AccountUpdateResult.NotFound("Account not found");
                    }
                    if (model.SpouseAccountIdSpecified && model.SpouseAccountId != null)
                    {
                        var spouseError = ValidateSpouseAccount(model.SpouseAccountId, account.Id, account.SpouseAccountId);
                        if (spouseError != null)
                        {
                            transaction.Rollback();
                            return AccountUpdateResult.ValidationError(spouseError);
                        }
                    }
                    var email = model.Email ?? account.Email;
                    var dob = model.Dob ?? account.DOB;
                    if (account.Email != email || account.DOB != dob)
                    {
                        var spouseId = model.SpouseAccountIdSpecified ? model.SpouseAccountId : account.SpouseAccountId;
                        var duplicateError = ValidateAccountEmail(email, dob, account.Id, account.ParentAccountId, spouseId,
                            checkSharing: !string.Equals(account.Email, email, StringComparison.OrdinalIgnoreCase));
                        if (duplicateError != null)
                        {
                            transaction.Rollback();
                            return AccountUpdateResult.ValidationError(duplicateError);
                        }
                    }

                    // hash password if it was entered
                    if (!string.IsNullOrEmpty(model.Password))
                        account.PasswordHash = BC.HashPassword(model.Password);

                    _mapper.Map(model, account);
                    if (model.SpouseAccountIdSpecified)
                        SetSpouse(account, model.SpouseAccountId);

                    account.Updated = DateTime.UtcNow;
                    var result = _userManager.UpdateAsync(account).GetAwaiter().GetResult();
                    if (!result.Succeeded)
                    {
                        transaction.Rollback();
                        _context.ChangeTracker.Clear();
                        return AccountUpdateResult.ValidationError(string.Join("; ", result.Errors.Select(error => error.Description)));
                    }

                    AccountResponse response = _mapper.Map<AccountResponse>(account);

                    transaction.Commit();
                    return AccountUpdateResult.Success(response);
                }
                catch
                {
                    transaction.Rollback();
                    throw;
                }
                finally
                {
                    semaphoreObject.Release();
                    log.LogInformation("Update after locking"); ;
                }
            }
        }

        private bool EmailExists(string email, string excludedAccountId = null)
        {
            var normalizedEmail = email.ToUpperInvariant();
            return _context.Accounts.Any(x => x.Id != excludedAccountId && x.Email != null && x.Email.ToUpper() == normalizedEmail);
        }

        private const string EmailSharingError = "This email is already in use. You may only share an email with your spouse or direct parent.";

        private string ValidateAccountEmail(string email, string dob, string excludedAccountId = null,
            string parentId = null, string spouseId = null, bool checkSharing = true)
        {
            if (string.IsNullOrEmpty(email)) return null;
            var normalizedEmail = email.ToUpperInvariant();
            var matches = _context.Accounts.Where(x => x.Id != excludedAccountId && x.Email != null && x.Email.ToUpper() == normalizedEmail);
            if (matches.Any(x => x.DOB == dob))
                return "Another account already uses this email and date of birth. Accounts sharing an email must have different dates of birth. Please check the date of birth entered.";
            if (checkSharing && matches.Any() && !matches.Any(x => x.Id == parentId || x.Id == spouseId))
                return EmailSharingError;
            return null;
        }

        public void VerifyEmail(VerifyEmailRequest model)
        {
            log.LogInformation("VerifyEmail before locking");
            semaphoreObject.Wait();

            using (IDbContextTransaction transaction = _context.Database.BeginTransaction())
            {
                try
                {
                    var account = _context.Accounts.SingleOrDefault(x => x.VerificationToken == model.Token && x.DOB == model.Dob);

                    if (account == null) throw new AppException("Verification failed");

                    account.Verified = DateTime.UtcNow;
                    account.VerificationToken = null;

                    _context.Accounts.Update(account);
                    _context.SaveChanges();
                    transaction.Commit();
                }
                catch (Exception ex)
                {
                    transaction.Rollback();
                    Console.WriteLine(Thread.CurrentThread.Name);
                    log.LogError(ex, Thread.CurrentThread.Name + "Error occurred in VerifyEmail:");
                    ExceptionDispatchInfo.Throw(ex);
                }
                finally
                {
                    semaphoreObject.Release();
                    log.LogInformation("VerifyEmail after locking");
                }
            }
        }

        public void ForgotPassword(ForgotPasswordRequest model, string origin)
        {
            log.LogInformation("ForgotPassword before locking");
            semaphoreObject.Wait();

            using (IDbContextTransaction transaction = _context.Database.BeginTransaction())
            {
                try
                {
                    var account = _context.Accounts.SingleOrDefault(x => x.Email == model.Email && x.DOB == model.Dob);

                    // always return ok response to prevent email enumeration
                    if (account == null)
                    {
                        throw new AppException("Email or DOB is incorrect");
                    }

                    // create reset token that expires after 1 day
                    account.ResetToken = randomTokenString();
                    account.ResetTokenExpires = DateTime.UtcNow.AddDays(1);

                    _context.Accounts.Update(account);
                    _context.SaveChanges();

                    // send email
                    SendPasswordResetEmail(account, origin).GetAwaiter().GetResult();

                    transaction.Commit();
                }
                catch (Exception ex)
                {
                    transaction.Rollback();
                    Console.WriteLine(Thread.CurrentThread.Name + "Error occurred.");
                    log.LogError(ex, Thread.CurrentThread.Name + "Error occurred in ForgotPassword:");
                    ExceptionDispatchInfo.Throw(ex);
                }
                finally
                {
                    semaphoreObject.Release();
                    log.LogInformation("ForgotPassword after locking");
                }
            }
        }

        public void ValidateResetToken(ValidateResetTokenRequest model)
        {
            log.LogInformation("ValidateResetToken before locking");
            semaphoreObject.Wait();
            try
            {
                var account = _context.Accounts.SingleOrDefault(x => x.ResetToken == model.Token && x.DOB == model.Dob && x.ResetTokenExpires > DateTime.UtcNow);

                if (account == null)
                    throw new AppException("Invalid token");
            }
            catch (Exception ex)
            {
                Console.WriteLine(Thread.CurrentThread.Name + "Error occurred.");
                log.LogError(ex, Thread.CurrentThread.Name + "Error occurred in ValidateResetToken:");
                ExceptionDispatchInfo.Throw(ex);
            }
            finally
            {
                semaphoreObject.Release();
                log.LogInformation("ValidateResetToken after locking");
            }
        }

        public void ResetPassword(ResetPasswordRequest model)
        {
            log.LogInformation("ResetPassword before locking");
            semaphoreObject.Wait();

            using (IDbContextTransaction transaction = _context.Database.BeginTransaction())
            {
                try
                {
                    var account = _context.Accounts.SingleOrDefault(x =>
                        x.ResetToken == model.Token &&
                        x.ResetTokenExpires > DateTime.UtcNow);

                    if (account == null)
                        throw new AppException("Invalid token");

                    // update password and remove reset token
                    account.PasswordHash = BC.HashPassword(model.Password);
                    account.PasswordReset = DateTime.UtcNow;
                    account.ResetToken = null;
                    account.ResetTokenExpires = null;

                    _context.Accounts.Update(account);
                    _context.SaveChanges();

                    transaction.Commit();
                }
                catch (Exception ex)
                {
                    transaction.Rollback();
                    Console.WriteLine(Thread.CurrentThread.Name + "Error occurred.");
                    log.LogError(ex, Thread.CurrentThread.Name + "Error occurred in ResetPassword:");
                    ExceptionDispatchInfo.Throw(ex);
                }
                finally
                {
                    semaphoreObject.Release();
                    log.LogInformation("ResetPassword after locking");
                }
            }
        }

        public IEnumerable<AccountResponse> GetAll()
        {
            log.LogInformation("GetAll before locking");
            semaphoreObject.Wait();

            try
            {
                var accounts = _context.Accounts
                    .Include(x => x.UserFunctions)
                    .Include(x => x.Schedules)
                    .Include(x => x.UnavailabilityPeriods)
                    .OrderBy(a => a.Created)
                    .ToList();
                return _mapper.Map<IList<AccountResponse>>(accounts);
            }
            catch (Exception ex)
            {
                Console.WriteLine(Thread.CurrentThread.Name + "Error occurred.");
                log.LogError(ex, Thread.CurrentThread.Name + "Error occurred in GetAll:");
                ExceptionDispatchInfo.Throw(ex);
                throw;
            }
            finally
            {
                semaphoreObject.Release();
                log.LogInformation("GetAll after locking");
            }
        }

        public IEnumerable<AccountResponse> GetAccountsForDateAndTask(AccountsByDateAndTaskDTO accountsByDateAndTaskDTO)
        {
            log.LogInformation("GetAccountsForDate before locking");
            semaphoreObject.Wait();

            try
            {
                var accounts = _context.Accounts
                  .Include(x => x.UserFunctions).Include(x => x.Schedules)
                  .Where(account => account.Schedules
                    .Any(s => s.Date.Equals(accountsByDateAndTaskDTO.DateStr) && s.UserFunction.Equals(accountsByDateAndTaskDTO.Task)))
                  .ToArray();

                return _mapper.Map<IList<AccountResponse>>(accounts);
            }
            catch (Exception ex)
            {
                Console.WriteLine(Thread.CurrentThread.Name + "Error occurred.");
                log.LogError(ex, Thread.CurrentThread.Name + "Error occurred in GetAccountsForDate:");
                ExceptionDispatchInfo.Throw(ex);
                throw;
            }
            finally
            {
                semaphoreObject.Release();
                log.LogInformation("GetAccountsForDate after locking");
            }
        }

        public ScheduleDateTimeResponse GetAllDates()
        {
            log.LogInformation("GetAllDates before locking");
            semaphoreObject.Wait();
            try
            {
                return GetAllDatesWithoutLock();
            }
            catch (Exception ex)
            {
                Console.WriteLine(Thread.CurrentThread.Name + "Error occurred.");
                log.LogError(ex, Thread.CurrentThread.Name + "Error occurred in GetAllDates:");
                ExceptionDispatchInfo.Throw(ex);
                throw;
            }
            finally
            {
                semaphoreObject.Release();
                log.LogInformation("GetAllDates after locking");
            }
        }

        public DateFunctionTeamResponse GetTeamsByFunctionForDate(string dateStr)
        {
            log.LogInformation("GetTeamsByFunctionForDate before locking");
            semaphoreObject.Wait();

            try
            {
                return GetTeamsByFunctionForDateWithoutLock(dateStr);
            }
            catch (Exception ex)
            {
                Console.WriteLine(Thread.CurrentThread.Name + "Error occurred.");
                log.LogError(ex, Thread.CurrentThread.Name + "Error occurred in GetTeamsByFunctionForDate:");
                ExceptionDispatchInfo.Throw(ex);
                throw;
            }
            finally
            {
                semaphoreObject.Release();
                log.LogInformation("GetTeamsByFunctionForDate after locking");
            }
        }

        public AccountResponse GetById(string id)
        {
            log.LogInformation("GetById before locking");
            semaphoreObject.Wait();

            try
            {
                var account = getAccount(id);

                AccountResponse retVal = _mapper.Map<AccountResponse>(account);

                return retVal;
            }
            catch (Exception ex)
            {
                Console.WriteLine(Thread.CurrentThread.Name + "Error occurred.");
                log.LogError(ex, Thread.CurrentThread.Name + "Error occurred in GetById:");
                ExceptionDispatchInfo.Throw(ex);
                throw;
            }
            finally
            {
                semaphoreObject.Release();
                log.LogInformation("GetById after locking");
            }
        }

        public AccountResponse DeleteSchedule(string id, UpdateScheduleRequest scheduleReq)
        {
            log.LogInformation("DeleteSchedule before locking");
            semaphoreObject.Wait();

            using (IDbContextTransaction transaction = _context.Database.BeginTransaction())
            {
                try
                {
                    var account = getAccount(id);

                    Schedule toRemove = null;

                    foreach (var item in account.Schedules)
                    {
                        string dateTime = scheduleReq.Date;
                        if ((item.Date == dateTime) && item.UserFunction == scheduleReq.UserFunction)
                        {
                            toRemove = item;
                            break; // Found
                        }
                    }
                    if (toRemove != null)
                    {
                        _context.Schedules.RemoveRange(toRemove);
                    }
                    else
                    {
                        log.LogInformation("DeleteSchedule got NULL from Schedules");
                        throw new AppException("The schedule has been already deleted");
                    }

                    account.Updated = DateTime.UtcNow;
                    _context.SaveChanges();
                    _hubContext.Clients.All.SendUpdate(id);

                    AccountResponse response = _mapper.Map<AccountResponse>(account);

                    transaction.Commit();

                    return response;
                }
                catch (Exception ex)
                {
                    transaction.Rollback();
                    Console.WriteLine(Thread.CurrentThread.Name + "Error occurred.", ex);
                    log.LogError(ex, Thread.CurrentThread.Name + "Error occurred in DeleteSchedule:");
                    ExceptionDispatchInfo.Throw(ex);
                    throw;
                }
                finally
                {
                    semaphoreObject.Release();
                    Console.WriteLine("DeleteSchedule after locking");
                }
            }
        }
        public void DeleteSchedules4Date(string dateStr)
        {
            log.LogInformation("DeleteSchedules4Date before locking");
            semaphoreObject.Wait();

            using (IDbContextTransaction transaction = _context.Database.BeginTransaction())
            {
                try
                {
                    var schedules = _context.Accounts.Include(x => x.Schedules).Include(x => x.UserFunctions).
                        Select(account => account.Schedules).SelectMany(s => s.Where(s => s.Date.Equals(dateStr))).ToArray();
                    _context.Schedules.RemoveRange(schedules);

                    _context.SaveChanges();
                    transaction.Commit();
                }
                catch (Exception ex)
                {
                    transaction.Rollback();
                    Console.WriteLine(Thread.CurrentThread.Name + "Error occurred.", ex);
                    log.LogError(ex, Thread.CurrentThread.Name + "Error occurred in DeleteSchedules4Date:");
                    ExceptionDispatchInfo.Throw(ex);
                }
                finally
                {
                    semaphoreObject.Release();
                    Console.WriteLine("DeleteSchedules4Date after locking");
                }
            }
        }
        public IEnumerable<UpdateScheduleRequest> DeleteAllSchedules()
        {
            log.LogInformation("DeleteAllSchedules before locking");
            semaphoreObject.Wait();

            using (IDbContextTransaction transaction = _context.Database.BeginTransaction())
            {
                try
                {
                    var foundSchedules = _context.Schedules.ToArray().ToList();
                    _context.Schedules.RemoveRange(foundSchedules);

                    _context.SaveChanges();
                    transaction.Commit();

                    var schedules = _context.Schedules;
                    return _mapper.Map<IList<UpdateScheduleRequest>>(schedules);
                }
                catch (Exception ex)
                {
                    transaction.Rollback();
                    Console.WriteLine(Thread.CurrentThread.Name + "Error occurred.");
                    log.LogError(ex, Thread.CurrentThread.Name + "Error occurred in DeleteAllSchedules:");
                    ExceptionDispatchInfo.Throw(ex);
                    throw;
                }
                finally
                {
                    semaphoreObject.Release();
                    log.LogInformation("DeleteAllSchedules after locking");
                }
            }
        }

        public Boolean DeleteAllTimeSlots()
        {
            log.LogInformation("DeleteAllTimeSlots before locking");
            semaphoreObject.Wait();
            try
            {
                using var transaction = _context.Database.BeginTransaction();
                _context.TimeSlotsTasks.ExecuteDelete();
                transaction.Commit();
                return true;
            }
            catch (Exception ex)
            {
                log.LogError(ex, "Error occurred in DeleteAllTimeSlots");
                throw;
            }
            finally
            {
                semaphoreObject.Release();
                log.LogInformation("DeleteAllTimeSlots after locking");
            }
        }

        public AccountResponse AddSchedule(string id, UpdateScheduleRequest scheduleReq)
        {
            log.LogInformation("AddSchedule before locking");
            semaphoreObject.Wait();

            using (IDbContextTransaction transaction = _context.Database.BeginTransaction())
            {
                try
                {
                    var account = getAccount(id);
                    var newSchedule = new Schedule();
                    newSchedule = _mapper.Map<Schedule>(scheduleReq);
                    var collection = account.Schedules.FindAll(s => s.Date == scheduleReq.Date
                                    && s.UserFunction == scheduleReq.UserFunction
                                    && s.ScheduleGroup == scheduleReq.ScheduleGroup);
                    if (collection.Count > 0)
                    {
                        throw new AppException(String.Format("Schedule for {0} {1} {2} is already defined for this account",
                            "Date: " + scheduleReq.Date,
                            "Task: " + scheduleReq.UserFunction,
                            (String.IsNullOrEmpty(scheduleReq.ScheduleGroup) ? "" : "Group: " + scheduleReq.ScheduleGroup)));
                    }
                    account.Schedules.Add(newSchedule);
                    _context.Accounts.Update(account);
                    _context.SaveChanges();
                    _hubContext.Clients.All.SendUpdate(id);

                    AccountResponse response = _mapper.Map<AccountResponse>(account);

                    transaction.Commit();

                    return response;
                }
                catch (Exception ex)
                {
                    transaction.Rollback();
                    Console.WriteLine(Thread.CurrentThread.Name + "Error occurred.");
                    log.LogError(ex, Thread.CurrentThread.Name + "Error occurred in AddSchedule:");
                    ExceptionDispatchInfo.Throw(ex);
                    throw;
                }
                finally
                {
                    semaphoreObject.Release();
                    log.LogInformation("AddSchedule after locking");
                }
            }
        }

        public AccountResponse UpdateSchedule(string id, UpdateScheduleRequest scheduleReq)
        {
            log.LogInformation("UpdateSchedule before locking");
            semaphoreObject.Wait();

            using (IDbContextTransaction transaction = _context.Database.BeginTransaction())
            {
                try
                {
                    var account = getAccount(id);

                    foreach (var schedule in account.Schedules)
                    {
                        if (schedule.Date.CompareTo(scheduleReq.Date) == 0 && schedule.UserFunction == scheduleReq.UserFunction)
                        {
                            string dateTime = scheduleReq.NewDate;
                            schedule.Date = dateTime;
                            schedule.UserFunction = scheduleReq.NewUserFunction;

                            // Reset notification flags
                            schedule.NotifiedWeekBefore = false;
                            schedule.NotifiedThreeDaysBefore = false;
                            break;
                        }
                    }
                    _context.Accounts.Update(account);
                    _context.SaveChanges();
                    _hubContext.Clients.All.SendUpdate(id);

                    AccountResponse response = _mapper.Map<AccountResponse>(account);

                    transaction.Commit();

                    return response;
                }
                catch (Exception ex)
                {
                    transaction.Rollback();
                    Console.WriteLine(Thread.CurrentThread.Name + "Error occurred.");
                    log.LogError(ex, Thread.CurrentThread.Name + "Error occurred in UpdateSchedule:");
                    ExceptionDispatchInfo.Throw(ex);
                    throw;
                }
                finally
                {
                    semaphoreObject.Release();
                    log.LogInformation("UpdateSchedule after locking");
                }
            }
        }
        public IEnumerable<AccountResponse> GetSchedules4Date(string dateStr)
        {
            log.LogInformation("GetSchedules4Date before locking");
            semaphoreObject.Wait();

            using (IDbContextTransaction transaction = _context.Database.BeginTransaction())
            {
                try
                {
                    var accounts = _context.Accounts.Include(x => x.Schedules).Include(x => x.UserFunctions).
                        Where(account => account.Schedules.Any(s => s.Date.Equals(dateStr))).ToArray();
                    AccountResponse[] response = _mapper.Map<AccountResponse[]>(accounts);
                    return response;
                }
                catch (Exception ex)
                {
                    transaction.Rollback();
                    Console.WriteLine(Thread.CurrentThread.Name + "Error occurred.");
                    log.LogError(ex, Thread.CurrentThread.Name + "Error occurred in GetSchedules4Date:");
                    ExceptionDispatchInfo.Throw(ex);
                    throw;
                }
                finally
                {
                    semaphoreObject.Release();
                    log.LogInformation("GetSchedules4Date after locking");
                }
            }
        }

        public (AccountResponse, string) DeleteFunction(string id, AgentTask task)
        {
            log.LogInformation("DeleteFunction before locking");
            semaphoreObject.Wait();

            using (IDbContextTransaction transaction = _context.Database.BeginTransaction())
            {
                try
                {
                    var account = getAccount(id);

                    var schedules = account.Schedules
                                      .Where(s => s.UserFunction.Equals(task.UserFunction))
                                      .ToArray();

                    if (schedules.Length != 0)
                    {
                        return (null, String.Format("Function is still being used by {0} schedule(s). Remove schedule(s) first", schedules.Length));
                        //throw new AppException(String.Format("Function is still being used by {0} schedule(s). Remove schedule(s) first", schedules.Length));
                    }

                    AgentTask toRemove = null;
                    // Purge all functions & UserFunctions  - we don't know which were changed
                    foreach (var item in account.UserFunctions)
                    {
                        if (item.UserFunction == task.UserFunction)
                        {
                            toRemove = item;
                            break; // Found
                        }
                    }
                    if (toRemove != null)
                    {
                        _context.UserFunctions.RemoveRange(toRemove);
                    }

                    account.Updated = DateTime.UtcNow;
                    _context.SaveChanges();
                    transaction.Commit();

                    return (_mapper.Map<AccountResponse>(account), "");
                }
                catch (Exception ex)
                {
                    transaction.Rollback();
                    Console.WriteLine(Thread.CurrentThread.Name + "Error occurred.");
                    log.LogError(ex, Thread.CurrentThread.Name + "Error occurred in DeleteFunction:");
                    ExceptionDispatchInfo.Throw(ex);
                    throw;
                }
                finally
                {
                    semaphoreObject.Release();
                    log.LogInformation("DeleteFunction after locking"); ;
                }
            }
        }

        public AccountResponse AddFunction(string id, AgentTask task)
        {
            log.LogInformation("AddFunction before locking");
            semaphoreObject.Wait();
            using (IDbContextTransaction transaction = _context.Database.BeginTransaction())
            {
                try
                {
                    var account = getAccount(id);
                    AgentTask t = account.UserFunctions.Find((t) => t.Equals(task));
                    if (t == null)
                    {
                        var newTask = new AgentTask();
                        newTask = _mapper.Map<AgentTask>(task);
                        account.UserFunctions.Add(newTask);
                        _context.Accounts.Update(account);
                    }
                    else
                    {
                        t.PreferredTime = task.PreferredTime;
                        _context.Accounts.Update(account);
                    }

                    if (task.IsGroup)
                    {
                        // 1. Find all agents that have the 'task' assigned to them
                        // 2. For each agent find the task belonging to the same group agent (task.Group value && task.UserFunction)
                        // 3. Update found agent tasks preferred time to the 'task' preferred time passed as
                        // a parameter to this method
                        var accounts = (_context.Accounts.Include(x => x.UserFunctions))
                        .Where(a => a.UserFunctions.Any(t => t.UserFunction.Equals(task.UserFunction) && t.Group.Equals(task.Group))).ToArray();

                        for (int i = 0; i < accounts.Length; i++)
                        {
                            if (account.Id != accounts[i].Id) // Skip just updated account
                            {
                                var tasks = accounts[i].UserFunctions.Where(uf => uf.Equals(task)).ToArray();
                                for (int j = 0; j < tasks.Length; j++)
                                {
                                    tasks[j].PreferredTime = task.PreferredTime;
                                }
                                _context.Accounts.Update(accounts[i]);
                            }
                        }
                    }

                    _context.SaveChanges();
                    transaction.Commit();

                    return _mapper.Map<AccountResponse>(account);
                }
                catch (Exception ex)
                {
                    transaction.Rollback();
                    Console.WriteLine(Thread.CurrentThread.Name + "Error occurred.");
                    log.LogError(ex, Thread.CurrentThread.Name + "Error occurred in AddFunction:");
                    ExceptionDispatchInfo.Throw(ex);
                    throw;
                }
                finally
                {
                    semaphoreObject.Release();
                    log.LogInformation("AddFunction after locking");
                }
            }
        }

        public IEnumerable<Account> TestAddFunction(string id, AgentTask task)
        {
            log.LogInformation("TestAddFunction before locking");
            semaphoreObject.Wait();
            using (IDbContextTransaction transaction = _context.Database.BeginTransaction())
            {
                try
                {
                    Account[] accounts = null;

                    if (task.IsGroup)
                    {
                        // 1. Find all agents that have the 'task' assigned to them
                        // 2. For each agent find the task belonging to the same group agent (task.Group value && task.UserFunction)
                        // 3. Update found agent tasks preferred time to the 'task' preferred time passed as
                        // a parameter to this method
                        accounts = (_context.Accounts.Include(x => x.UserFunctions))
                        .Where(a => a.UserFunctions.Any(t => t.UserFunction.Equals(task.UserFunction) && t.Group.Equals(task.Group))).ToArray();
                    }

                    _context.SaveChanges();
                    transaction.Commit();

                    return accounts;
                }
                catch (Exception ex)
                {
                    transaction.Rollback();
                    Console.WriteLine(Thread.CurrentThread.Name + "Error occurred.");
                    log.LogError(ex, Thread.CurrentThread.Name + "Error occurred in TestAddFunction:");
                    ExceptionDispatchInfo.Throw(ex);
                    throw;
                }
                finally
                {
                    semaphoreObject.Release();
                    log.LogInformation("TestAddFunction after locking");
                }
            }
        }

        /*
        User functions
        */
        public AccountResponse MoveSchedule2Pool(string id, UpdateScheduleRequest scheduleReq)
        {
            var autoEmail = GetAutoEmail();

            log.LogInformation("MoveSchedule2Pool before locking");
            semaphoreObject.Wait();

            using (IDbContextTransaction transaction = _context.Database.BeginTransaction())
            {
                try
                {
                    var account = getAccount(id);
                    log.LogInformation("MoveSchedule2Pool before locking for {0}. Date {1} function {2}",
                        account.FirstName, scheduleReq.Date, scheduleReq.UserFunction);

                    Schedule toRemove = null;

                    foreach (var item in account.Schedules)
                    {
                        string dateTime = scheduleReq.Date;
                        if ((item.Date == dateTime) && item.UserFunction == scheduleReq.UserFunction)
                        {
                            toRemove = item;
                            break; // Found
                        }
                    }
                    if (toRemove != null)
                    {
                        log.LogInformation("MoveSchedule2Pool putting: " + scheduleReq.Date + "/" + scheduleReq.UserFunction + " to pool");
                        PushToPool(account, scheduleReq);

                        account.Schedules.Remove(toRemove);
                        _context.Schedules.RemoveRange(toRemove); // To remove from DB
                        account.Updated = DateTime.UtcNow;
                        _context.Accounts.Update(account);
                        _context.SaveChanges();
                        _hubContext.Clients.All.SendUpdate(id);

                        if (autoEmail)
                        {
                            SendEmail2AllRolesAndAdmins(account, toRemove);
                        }
                    }
                    else
                    {
                        log.LogWarning("Schedule did not exist in the schdule functions for {0}. Date {1} function {2}",
                            account.FirstName, scheduleReq.Date, scheduleReq.UserFunction);
                        throw new AppException("The schedule has been already removed");
                    }
                    transaction.Commit();
                    return _mapper.Map<AccountResponse>(account);
                }
                catch (Exception ex)
                {
                    transaction.Rollback();
                    Console.WriteLine(Thread.CurrentThread.Name + "Error occurred.");
                    log.LogError(ex, Thread.CurrentThread.Name + "Error occurred in MoveSchedule2Pool:");
                    ExceptionDispatchInfo.Throw(ex);
                    throw;
                }
                finally
                {
                    semaphoreObject.Release();
                    log.LogInformation("MoveSchedule2Pool after locking");
                }
            }
        }

        public AccountResponse GetScheduleFromPool(string id, UpdateScheduleRequest scheduleReq)
        {

            log.LogInformation("GetScheduleFromPool before locking");
            semaphoreObject.Wait();
            using (IDbContextTransaction transaction = _context.Database.BeginTransaction())
            {
                try
                {
                    log.LogInformation("GetScheduleFromPool removing: " + scheduleReq.Date + "/" + scheduleReq.UserFunction + " from pool");

                    var account = getAccount(id);

                    var poolElement = PopFromPool(account, scheduleReq);

                    if (poolElement != null)
                    {
                        // Schedule not found in the current functions - create one
                        Schedule schedule = new Schedule();
                        schedule.Date = poolElement.Date;
                        schedule.UserFunction = poolElement.UserFunction;
                        schedule.Email = account.Email;
                        schedule.Dob = account.DOB;
                        schedule.UserAvailability = scheduleReq.UserAvailability;
                        schedule.Required = scheduleReq.Required;
                        schedule.ScheduleGroup = scheduleReq.ScheduleGroup == null ? "" : scheduleReq.ScheduleGroup;


                        account.Schedules.Add(schedule);
                        _context.Accounts.Update(account);
                        _context.SaveChanges();
                        _hubContext.Clients.All.SendUpdate(id);

                        AccountResponse response = _mapper.Map<AccountResponse>(account);

                        transaction.Commit();

                        return response;
                    }
                    else
                    {
                        // Pool element not found - do nothing for now
                        log.LogInformation("GetScheduleFromPool got NULL from Pool elements");
                        account = null;
                        throw new AppException("The schedule has been already taken");
                    }
                }
                catch (Exception ex)
                {
                    transaction.Rollback();
                    Console.WriteLine(Thread.CurrentThread.Name + "Error occurred.");
                    log.LogError(ex, Thread.CurrentThread.Name + "Error occurred in GetScheduleFromPool:");
                    ExceptionDispatchInfo.Throw(ex);
                    throw;
                }
                finally
                {
                    semaphoreObject.Release();
                    log.LogInformation("GetScheduleFromPool after locking");
                }
            }
        }
        public SchedulePoolElementsResponse GetAllAvailablePoolElements()
        {
            SchedulePoolElementsResponse response = new SchedulePoolElementsResponse();
            log.LogInformation("GetAllAvailablePoolElements before locking");
            semaphoreObject.Wait();
            try
            {
                response.SchedulePoolElements = _context.SchedulePoolElements.ToList();
            }
            finally
            {
                semaphoreObject.Release();
                log.LogInformation("GetAllAvailablePoolElements after locking");
            }

            return response;
        }

        public SchedulePoolElementsResponse GetAvailablePoolElementsForAccount(string id)
        {
            SchedulePoolElementsResponse response = new SchedulePoolElementsResponse();
            log.LogInformation("GetAvailablePoolElementsForAccount before locking");
            semaphoreObject.Wait();
            try
            {
                var account = getAccount(id);
                List<SchedulePoolElement> list = new List<SchedulePoolElement>();

                foreach (var poolElement in _context.SchedulePoolElements.ToList())
                {
                    foreach (var function in account.UserFunctions)
                    {
                        if (function.UserFunction == poolElement.UserFunction)
                        {
                            list.Add(poolElement);
                            break;
                        }
                    }
                }
                response.SchedulePoolElements = list;
            }
            finally
            {
                semaphoreObject.Release();
                log.LogInformation("GetAvailablePoolElementsForAccount after locking");
            }
            return response;
        }
        public SchedulePoolElement RemoveFromPool(int id, string email, string userFunction)
        {
            log.LogInformation("GetScheduleFromPool before locking");
            semaphoreObject.Wait();

            using (IDbContextTransaction transaction = _context.Database.BeginTransaction())
            {
                try
                {
                    var schedulePoolAll = _context.SchedulePoolElements.ToList();
                    SchedulePoolElement poolElement = null;
                    foreach (var elem in schedulePoolAll)
                    {
                        if (id == elem.Id && email == elem.Email && userFunction == elem.UserFunction)
                        {
                            poolElement = elem;
                            break;
                        }
                    }
                    if (poolElement != null)
                    {
                        _context.SchedulePoolElements.Remove(poolElement);
                        _context.SaveChanges();
                        transaction.Commit();
                        return poolElement;
                    }
                    else
                    {
                        transaction.Commit();
                        return null;
                    }
                }
                catch (Exception ex)
                {
                    transaction.Rollback();
                    Console.WriteLine(Thread.CurrentThread.Name + "Error occurred.");
                    log.LogError(ex, Thread.CurrentThread.Name + "Error occurred in RemoveFromPool:");
                }
                finally
                {
                    semaphoreObject.Release();
                    log.LogInformation("GetScheduleFromPool after locking");
                }
            }
            return null;
        }
        public void Delete(string id, bool deleteDescendants = false)
        {
            log.LogInformation("Delete before locking");
            semaphoreObject.Wait();
            try
            {
                using var transaction = _context.Database.BeginTransaction();
                try
                {
                    var accounts = LoadAccountsForDeletion();
                    if (!accounts.Any(account => account.Id == id))
                        throw new AppException("Account not found");
                    var deletingIds = new HashSet<string> { id };
                    var children = accounts.Where(account => account.ParentAccountId != null)
                        .ToLookup(account => account.ParentAccountId);
                    var pending = new Queue<string>();
                    pending.Enqueue(id);
                    while (pending.Count > 0)
                    {
                        foreach (var child in children[pending.Dequeue()])
                            if (deletingIds.Add(child.Id)) pending.Enqueue(child.Id);
                    }
                    if (!deleteDescendants && deletingIds.Count > 1)
                        throw new AppException("Only an administrator can delete an account with child accounts");
                    DeleteAccountsAndDetachRelationships(accounts, deletingIds);
                    transaction.Commit();
                }
                catch
                {
                    transaction.Rollback();
                    _context.ChangeTracker.Clear();
                    throw;
                }
            }
            finally
            {
                semaphoreObject.Release();
                log.LogInformation("Delete after locking");
            }
        }

        private List<Account> LoadAccountsForDeletion() => _context.Accounts
            .Include(account => account.RefreshTokens).Include(account => account.Schedules)
            .Include(account => account.UserFunctions).ToList();

        private void DeleteAccountsAndDetachRelationships(List<Account> accounts, HashSet<string> deletingIds)
        {
            foreach (var account in accounts)
            {
                var changed = false;
                if (account.ParentAccountId != null && deletingIds.Contains(account.ParentAccountId))
                {
                    account.ParentAccountId = null;
                    changed = true;
                }
                if (account.SpouseAccountId != null && deletingIds.Contains(account.SpouseAccountId))
                {
                    account.SpouseAccountId = null;
                    changed = true;
                }
                if (changed && !deletingIds.Contains(account.Id))
                    account.ConcurrencyStamp = Guid.NewGuid().ToString();
            }
            _context.SaveChanges();
            _context.Accounts.RemoveRange(accounts.Where(account => deletingIds.Contains(account.Id)));
            _context.SaveChanges();
        }

        private string ValidateSpouseAccount(string spouseId, string accountId = null, string existingSpouseId = null)
        {
            var spouse = _context.Accounts.SingleOrDefault(account => account.Id == spouseId);
            if (spouse == null)
                return "Spouse account does not exist";
            if (spouse.Id == accountId)
                return "An account cannot be its own spouse";
            if (spouse.ParentAccountId != null && spouse.Id != existingSpouseId)
                return "Spouse account must be a top-level account";
            return null;
        }

        private void SetSpouse(Account account, string spouseId)
        {
            // Clear incoming links to both endpoints, including legacy one-way links.
            var incoming = _context.Accounts
                .Where(a => a.SpouseAccountId == account.Id || (spouseId != null && a.SpouseAccountId == spouseId))
                .ToList();
            foreach (var other in incoming)
            {
                other.SpouseAccountId = null;
                if (other.Id != account.Id)
                    other.ConcurrencyStamp = Guid.NewGuid().ToString();
            }

            account.SpouseAccountId = spouseId;
            if (spouseId != null)
            {
                var spouse = _context.Accounts.Single(a => a.Id == spouseId);
                spouse.SpouseAccountId = account.Id;
                spouse.ConcurrencyStamp = Guid.NewGuid().ToString();
            }
        }

        public Byte[] DownloadSchedules()
        {
            log.LogInformation("DownloadSchedules before locking");
            semaphoreObject.Wait();

            using (MemoryStream memory = new MemoryStream())
            {
                using (BufferedStream stream = new BufferedStream(memory))
                {
                    // Initialize document object
                    PdfWriter writer = new PdfWriter(stream);
                    PdfDocument pdf = new PdfDocument(writer);
                    writer.SetCloseStream(false);

                    pdf.SetDefaultPageSize(PageSize.A4.Rotate());
                    Document document = new Document(pdf);

                    using (IDbContextTransaction transaction = _context.Database.BeginTransaction())
                    {
                        try
                        {
                            List<ScheduleDateTime> dateTimeList = GetAllDatesWithoutLock().ScheduleDateTimes;

                            List<ScheduleDateTime> sortedList = dateTimeList;
                            var scheduleDateTimeComparer = new Comparison<ScheduleDateTime>(AccountService.CompareScheduleDateTime);
                            sortedList.Sort(scheduleDateTimeComparer);

                            int index = 0;
                            foreach (ScheduleDateTime dateTime in sortedList)
                            {
                                List<DateFunctionTeam> dateFunctionTeams = GetTeamsByFunctionForDateWithoutLock(dateTime.Date).DateFunctionTeams;
                                Paragraph dateParagraph = new Paragraph(dateTime.Date)
                                       .SetTextAlignment(TextAlignment.CENTER)
                                       .SetFontSize(20).SetMultipliedLeading(1.0f);
                                document.Add(dateParagraph);

                                var date = DateTime.ParseExact(dateTime.Date, ConstantsDefined.DateTimeFormat, CultureInfo.InvariantCulture);
                                Paragraph day = new Paragraph(date.DayOfWeek.ToString())
                                       .SetTextAlignment(TextAlignment.CENTER)
                                       .SetFontSize(20).SetMultipliedLeading(1.0f);
                                document.Add(day);

                                List<DateFunctionTeam> sortedDateFunctionTeams = dateFunctionTeams.OrderBy(o => o.UserFunction).ToList();
                                foreach (DateFunctionTeam team in sortedDateFunctionTeams)
                                {
                                    Paragraph header = new Paragraph(team.UserFunction)
                                           .SetTextAlignment(TextAlignment.LEFT)
                                           .SetFontSize(15).SetMultipliedLeading(1.0f);
                                    document.Add(header);
                                    Table table = new Table(UnitValue.CreatePercentArray(5)).UseAllAvailableWidth();
                                    table.SetKeepTogether(true);
                                    table.SetMarginBottom(10);


                                    var boldFont = PdfFontFactory.CreateFont(iText.IO.Font.Constants.StandardFonts.TIMES_ROMAN);
                                    var color = new DeviceRgb(210, 210, 210);
                                    iText.Layout.Style style = new iText.Layout.Style()
                                        .SetBackgroundColor(new DeviceRgb(210, 210, 210))
                                        .SetFont(boldFont);
                                    //table.AddHeaderCell(new Paragraph().AddStyle(style).Add(new Text("Task")));
                                    table.AddHeaderCell(new Paragraph().AddStyle(style).Add(new Text("First Name")));
                                    table.AddHeaderCell(new Paragraph().AddStyle(style).Add(new Text("Second Name")));
                                    table.AddHeaderCell(new Paragraph().AddStyle(style).Add(new Text("E-mail")));
                                    table.AddHeaderCell(new Paragraph().AddStyle(style).Add(new Text("DOB")));
                                    table.AddHeaderCell(new Paragraph().AddStyle(style).Add(new Text("Group")));

                                    foreach (User user in team.Users)
                                    {
                                        iText.Layout.Element.Cell cell = new iText.Layout.Element.Cell(1, 1);
                                        //cell.Add(new Paragraph(new Text(user.Function)));
                                        //table.AddCell(cell);

                                        cell = new iText.Layout.Element.Cell(1, 1);
                                        cell.Add(new Paragraph(new Text(user.FirstName)));
                                        table.AddCell(cell);

                                        cell = new iText.Layout.Element.Cell(1, 1);
                                        cell.Add(new Paragraph(new Text(user.LastName)));
                                        table.AddCell(cell);

                                        cell = new iText.Layout.Element.Cell(1, 1);
                                        cell.Add(new Paragraph(new Text(user.Email)));
                                        table.AddCell(cell);

                                        cell = new iText.Layout.Element.Cell(1, 1);
                                        cell.Add(new Paragraph(new Text(user.DOB)));
                                        table.AddCell(cell);

                                        cell = new iText.Layout.Element.Cell(1, 1);
                                        cell.Add(new Paragraph(new Text(user.ScheduleGroup)));
                                        table.AddCell(cell);
                                    }
                                    document.Add(table);
                                }
                                index++;
                                if (index < sortedList.Count)
                                    document.Add(new AreaBreak());
                            }
                            document.Close();
                            stream.Position = 0;

                            MemoryStream memoryPaginated = new MemoryStream();
                            ManipulatePdf(memory, memoryPaginated);

                            return memoryPaginated.GetBuffer();
                        }
                        catch (Exception ex)
                        {
                            transaction.Rollback();
                            Console.WriteLine(Thread.CurrentThread.Name + "Error occurred.");
                            log.LogError(ex, Thread.CurrentThread.Name + "Error occurred in DownloadSchedules:");
                            ExceptionDispatchInfo.Throw(ex);
                            throw;
                        }
                        finally
                        {
                            semaphoreObject.Release();
                            log.LogInformation("DownloadSchedules after locking");
                        }
                    }
                }
            }
        }

        public List<AgentTaskConfig> GetAllAgentTaskConfigs()
        {
            log.LogInformation("GetAllAgentTaskConfigs before locking");
            semaphoreObject.Wait();

            using (IDbContextTransaction transaction = _context.Database.BeginTransaction())
            {
                try
                {
                    transaction.Commit();
                    return _context.AgentTaskConfigs.ToList();
                }
                catch (Exception ex)
                {
                    transaction.Rollback();
                    Console.WriteLine(Thread.CurrentThread.Name + "Error occurred.");
                    log.LogError(ex, Thread.CurrentThread.Name + "Error occurred in GetAllAgentTaskConfigs:");
                    ExceptionDispatchInfo.Throw(ex);
                    throw;
                }
                finally
                {
                    semaphoreObject.Release();
                    log.LogInformation("GetAllAgentTaskConfigs after locking");
                }
            }
        }
        public AgentTaskConfig[] UpdateAgentTaskConfig(string id, UpdateAgentTaskConfigRequest agentTaskConfigReq)
        {
            log.LogInformation("CreateAgentTaskConfig before locking");
            semaphoreObject.Wait();

            using (IDbContextTransaction transaction = _context.Database.BeginTransaction())
            {
                try
                {
                    AgentTaskConfig cfg = _context.AgentTaskConfigs.Where(task => task.AgentTaskStr.Equals(agentTaskConfigReq.AgentTaskStr)).SingleOrDefault();
                    if (cfg == null) // Agent task def not found
                    {
                        cfg = agentTaskConfigReq;
                        _context.AgentTaskConfigs.Add(cfg);
                    }
                    else
                    {
                        cfg.IsGroup = agentTaskConfigReq.IsGroup;
                        _context.AgentTaskConfigs.Update(cfg);
                    }
                    _context.SaveChanges();
                    transaction.Commit();
                    return _context.AgentTaskConfigs.ToArray();
                }
                catch (Exception ex)
                {
                    transaction.Rollback();
                    Console.WriteLine(Thread.CurrentThread.Name + "Error occurred.");
                    log.LogError(ex, Thread.CurrentThread.Name + "Error occurred in CreateAgentTaskConfig:");
                    ExceptionDispatchInfo.Throw(ex);
                    throw;
                }
                finally
                {
                    semaphoreObject.Release();
                    log.LogInformation("CreateAgentTaskConfig after locking");
                }
            }
        }
        public void DeleteAgentTaskConfig(string id)
        {
            log.LogInformation("DeleteAgentTaskConfig before locking");
            semaphoreObject.Wait();

            using (IDbContextTransaction transaction = _context.Database.BeginTransaction())
            {
                try
                {
                    AgentTaskConfig cfg = _context.AgentTaskConfigs.Where(task => task.AgentTaskStr.Equals(id)).SingleOrDefault();
                    Debug.Assert(cfg != null, "Configuration for AgentTaskStr=" + id + " does not exist");
                    _context.AgentTaskConfigs.RemoveRange(cfg);
                    _context.SaveChanges();
                    transaction.Commit();
                }
                catch (Exception ex)
                {
                    transaction.Rollback();
                    Console.WriteLine(Thread.CurrentThread.Name + "Error occurred.", ex);
                    log.LogError(ex, Thread.CurrentThread.Name + "Error occurred in DeleteAgentTaskConfig:");
                    ExceptionDispatchInfo.Throw(ex);
                }
                finally
                {
                    semaphoreObject.Release();
                    Console.WriteLine("DeleteAgentTaskConfig after locking");
                }
            }
        }
        public void DeleteAllAgentTaskConfigs()
        {
            log.LogInformation("DeleteAllAgentTaskConfigs before locking");
            semaphoreObject.Wait();

            using (IDbContextTransaction transaction = _context.Database.BeginTransaction())
            {
                try
                {
                    var foundAgentTaskConfigs = _context.AgentTaskConfigs.ToArray().ToList();
                    _context.AgentTaskConfigs.RemoveRange(foundAgentTaskConfigs);

                    _context.SaveChanges();
                    transaction.Commit();
                }
                catch (Exception ex)
                {
                    transaction.Rollback();
                    Console.WriteLine(Thread.CurrentThread.Name + "Error occurred.");
                    log.LogError(ex, Thread.CurrentThread.Name + "Error occurred in DeleteAllAgentTaskConfigs:");
                    ExceptionDispatchInfo.Throw(ex);
                }
                finally
                {
                    semaphoreObject.Release();
                    log.LogInformation("DeleteAllAgentTaskConfigs after locking");
                }
            }
        }

        public void UploadUserAccounts(string path, bool useTestPassword = false)
        {
            semaphoreObject.Wait();
            try
            {
                using var transaction = _context.Database.BeginTransaction();
                try
                {
                    var accounts = LoadAccountsForDeletion();
                    var deletingIds = accounts.Where(account => account.Role != Role.Admin).Select(account => account.Id).ToHashSet();
                    DeleteAccountsAndDetachRelationships(accounts, deletingIds);
                    PopulateUsers(path, useTestPassword);
                    transaction.Commit();
                }
                catch
                {
                    transaction.Rollback();
                    _context.ChangeTracker.Clear();
                    throw;
                }
            }
            finally
            {
                semaphoreObject.Release();
                log.LogInformation("UploadAccounts after locking");
            }
        }
        public Boolean GenerateSchedules()
        {
            DeleteAllSchedules();

            log.LogInformation("UploadTimeSlots before locking");
            semaphoreObject.Wait();

            try
            {
                /* Create output file*/
                string folderName = "Upload";
                string contentRootPath = _hostingEnvironment.ContentRootPath;
                string newPath = System.IO.Path.Combine(contentRootPath, folderName);
                if (!Directory.Exists(newPath))
                {
                    Directory.CreateDirectory(newPath);
                }

                string inputfullPath = System.IO.Path.Combine(newPath, A2T_INPUT);
                string outputfullResultPath = System.IO.Path.Combine(newPath, A2T_OUTPUT);
                // Delete previous files if they exist
                System.IO.File.Delete(inputfullPath);
                System.IO.File.Delete(outputfullResultPath);
                using (var resultStream = new StreamWriter(inputfullPath))
                {
                    WriteAgents2TasksInputFile(resultStream);
                    WriteTimeSlots2Tasks2InputFile(resultStream);
                }
                Runa2tExeAsync(inputfullPath, outputfullResultPath);
                CreateSchedulesFromOutput(outputfullResultPath);
                return true;
            }
            catch (Exception ex)
            {
                Console.WriteLine(Thread.CurrentThread.Name + "Error occurred.");
                log.LogError(ex, Thread.CurrentThread.Name + "Error occurred in UploadAccounts:");
                ExceptionDispatchInfo.Throw(ex);
                throw;
            }
            finally
            {
                log.LogInformation("UploadAccounts after locking");
                semaphoreObject.Release();
            }
        }

        public TimeSlotTasks[] GetTimeSlotsTasks()
        {
            log.LogInformation("GetTimeSlotsTasks before locking");
            semaphoreObject.Wait();

            using (IDbContextTransaction transaction = _context.Database.BeginTransaction())
            {
                try
                {
                    var response = _context.TimeSlotsTasks.ToArray();
                    return response;
                }
                catch (Exception ex)
                {
                    transaction.Rollback();
                    Console.WriteLine(Thread.CurrentThread.Name + "Error occurred.");
                    log.LogError(ex, Thread.CurrentThread.Name + "Error occurred in GetTimeSlotsTasks:");
                    ExceptionDispatchInfo.Throw(ex);
                    throw;
                }
                finally
                {
                    semaphoreObject.Release();
                    log.LogInformation("GetTimeSlotsTasks after locking");
                }
            }
        }

        public TimeSlotTasks[] SetTimeSlotsTasks(TimeSlotTasks slotFromClient)
        {
            log.LogInformation("SetTimeSlotsTasks before locking");
            semaphoreObject.Wait();

            using (IDbContextTransaction transaction = _context.Database.BeginTransaction())
            {
                var slot = _context.TimeSlotsTasks
                                  .Where(task => task.Date.Equals(slotFromClient.Date)).FirstOrDefault();
                try
                {
                    if (slot == null)
                    {
                        _context.TimeSlotsTasks.Add(slotFromClient);
                    }
                    else
                    {
                        slot.Tasks = slotFromClient.Tasks;
                    }
                    _context.SaveChanges();
                    transaction.Commit();
                    var response = _context.TimeSlotsTasks.ToArray();
                    return response;
                }
                catch (Exception ex)
                {
                    transaction.Rollback();
                    Console.WriteLine(Thread.CurrentThread.Name + "Error occurred.");
                    log.LogError(ex, Thread.CurrentThread.Name + "Error occurred in SetTimeSlotsTasks:");
                    ExceptionDispatchInfo.Throw(ex);
                    throw;
                }
                finally
                {
                    semaphoreObject.Release();
                    log.LogInformation("SetTimeSlotsTasks after locking");
                }
            }
        }

        public TimeSlotTasks[] GenerateWeekendTimeSlots(int year)
        {
            if (year < 1 || year > 9999)
                throw new ArgumentOutOfRangeException(nameof(year));

            var rules = GetWeekendTimeSlotRules();
            semaphoreObject.Wait();
            try
            {
                var defaultTasks = GetWeekendDefaultTasks(rules);
                using var transaction = _context.Database.BeginTransaction();
                var existing = _context.TimeSlotsTasks.ToArray();
                var dates = existing.Select(slot => slot.Date).ToHashSet(StringComparer.Ordinal);
                var start = new DateTime(year, 1, 1);
                for (var day = 0; day < (DateTime.IsLeapYear(year) ? 366 : 365); day++)
                {
                    var date = start.AddDays(day);
                    if (!rules.TryGetValue(date.DayOfWeek, out var times))
                        continue;
                    foreach (var time in times)
                    {
                        var key = date.Add(time).ToString(ConstantsDefined.DateTimeFormat, CultureInfo.InvariantCulture);
                        if (dates.Add(key))
                        {
                            defaultTasks.TryGetValue((date.DayOfWeek, time), out var tasks);
                            _context.TimeSlotsTasks.Add(new TimeSlotTasks { Date = key, Tasks = tasks ?? string.Empty });
                        }
                    }
                }
                _context.SaveChanges();
                transaction.Commit();
                return _context.TimeSlotsTasks.ToArray();
            }
            catch (Exception ex)
            {
                log.LogError(ex, "Unable to generate weekend time slots for {Year}", year);
                throw;
            }
            finally
            {
                semaphoreObject.Release();
            }
        }

        private Dictionary<DayOfWeek, List<TimeSpan>> GetWeekendTimeSlotRules()
        {
            var rules = new Dictionary<DayOfWeek, List<TimeSpan>>();
            foreach (var day in _configuration.GetSection("WeekendTimeSlots").GetChildren())
            {
                if ((!day.Key.Equals("Saturday", StringComparison.OrdinalIgnoreCase) && !day.Key.Equals("Sunday", StringComparison.OrdinalIgnoreCase)) || day.Value != null)
                    throw new InvalidOperationException($"Invalid WeekendTimeSlots day '{day.Key}'. Use Saturday or Sunday with an array of times.");
                var dayOfWeek = Enum.Parse<DayOfWeek>(day.Key, true);
                var times = new List<TimeSpan>();
                foreach (var entry in day.GetChildren())
                {
                    if (entry.GetChildren().Any() || !TimeOnly.TryParseExact(entry.Value, "HH:mm", CultureInfo.InvariantCulture, DateTimeStyles.None, out var time))
                        throw new InvalidOperationException($"Invalid WeekendTimeSlots time for {day.Key}. Use HH:mm in 24-hour time.");
                    if (times.Contains(time.ToTimeSpan()))
                        throw new InvalidOperationException($"Duplicate WeekendTimeSlots time for {day.Key}: {entry.Value}.");
                    times.Add(time.ToTimeSpan());
                }
                if (times.Count == 0)
                    throw new InvalidOperationException($"WeekendTimeSlots {day.Key} must contain at least one time.");
                rules.Add(dayOfWeek, times);
            }
            if (rules.Count == 0)
                throw new InvalidOperationException("WeekendTimeSlots must specify at least one Saturday or Sunday time.");
            return rules;
        }

        private Dictionary<(DayOfWeek Day, TimeSpan Time), string> GetWeekendDefaultTasks(Dictionary<DayOfWeek, List<TimeSpan>> rules)
        {
            var defaults = new Dictionary<(DayOfWeek, TimeSpan), string>();
            var section = _configuration.GetSection("WeekendDefaultTasks");
            if (section.Value != null)
                throw new InvalidOperationException("WeekendDefaultTasks must contain Saturday or Sunday lists.");

            var validTasks = GetTasksArray().Concat(GetGroupTasksArray()).ToHashSet(StringComparer.Ordinal);
            foreach (var day in section.GetChildren())
            {
                if ((!day.Key.Equals("Saturday", StringComparison.OrdinalIgnoreCase) && !day.Key.Equals("Sunday", StringComparison.OrdinalIgnoreCase)) || day.Value != null)
                    throw new InvalidOperationException($"Invalid WeekendDefaultTasks day '{day.Key}'.");
                var dayOfWeek = Enum.Parse<DayOfWeek>(day.Key, true);
                foreach (var entry in day.GetChildren())
                {
                    if (!int.TryParse(entry.Key, NumberStyles.None, CultureInfo.InvariantCulture, out _) || entry.Value != null ||
                        entry.GetChildren().Any(child => !child.Key.Equals("Time", StringComparison.OrdinalIgnoreCase) && !child.Key.Equals("Tasks", StringComparison.OrdinalIgnoreCase)) ||
                        !TimeOnly.TryParseExact(entry["Time"], "HH:mm", CultureInfo.InvariantCulture, DateTimeStyles.None, out var time) ||
                        entry.GetSection("Time").GetChildren().Any())
                        throw new InvalidOperationException($"Invalid WeekendDefaultTasks entry for {day.Key}. Use a Time in HH:mm format and a Tasks array.");
                    var slot = (dayOfWeek, time.ToTimeSpan());
                    if (!rules.TryGetValue(dayOfWeek, out var times) || !times.Contains(slot.Item2))
                        throw new InvalidOperationException($"WeekendDefaultTasks time {day.Key} {time:HH:mm} is not configured in WeekendTimeSlots.");
                    var tasksSection = entry.GetSection("Tasks");
                    // The JSON configuration provider represents an empty array as an empty value.
                    if (!string.IsNullOrEmpty(tasksSection.Value))
                        throw new InvalidOperationException($"WeekendDefaultTasks tasks for {day.Key} {time:HH:mm} must be an array.");
                    var tasks = new List<string>();
                    foreach (var task in tasksSection.GetChildren())
                    {
                        if (!int.TryParse(task.Key, NumberStyles.None, CultureInfo.InvariantCulture, out _) || task.GetChildren().Any() ||
                            string.IsNullOrWhiteSpace(task.Value) || task.Value.Any(char.IsWhiteSpace) || !validTasks.Contains(task.Value))
                            throw new InvalidOperationException($"Invalid task in WeekendDefaultTasks for {day.Key} {time:HH:mm}. Tasks must match configured task names.");
                        tasks.Add(task.Value);
                    }
                    if (tasks.GroupBy(task => task, StringComparer.Ordinal).Any(group => group.Count() > 10))
                        throw new InvalidOperationException($"WeekendDefaultTasks for {day.Key} {time:HH:mm} cannot contain more than 10 of the same task.");
                    if (!defaults.TryAdd(slot, string.Join(" ", tasks)))
                        throw new InvalidOperationException($"Duplicate WeekendDefaultTasks time for {day.Key}: {time:HH:mm}.");
                }
            }
            return defaults;
        }

        public Boolean DeleteTimeSlotsTasks(TimeSlotTasks slotFromClient)
        {
            log.LogInformation("DeleteTimeSlotsTasks before locking");
            semaphoreObject.Wait();

            using (IDbContextTransaction transaction = _context.Database.BeginTransaction())
            {
                var slot = _context.TimeSlotsTasks
                                  .Where(task => task.Date.Equals(slotFromClient.Date)).FirstOrDefault();
                try
                {
                    _context.TimeSlotsTasks.Remove(slot);
                    _context.SaveChanges();
                    transaction.Commit();
                    var response = true;// _context.TimeSlotsTasks.ToList();
                    return response;
                }
                catch (Exception ex)
                {
                    transaction.Rollback();
                    Console.WriteLine(Thread.CurrentThread.Name + "Error occurred.");
                    log.LogError(ex, Thread.CurrentThread.Name + "Error occurred in DeleteTimeSlotsTasks:");
                    ExceptionDispatchInfo.Throw(ex);
                    throw;
                }
                finally
                {
                    semaphoreObject.Release();
                    log.LogInformation("DeleteTimeSlotsTasks after locking");
                }
            }
        }
        public void ImportTimeSlotsTasks(string xlsmfullPath)
        {
            // Creates workbook
            Workbook workbook = new Workbook(xlsmfullPath);

            //Gets first worksheet
            Worksheet worksheet = workbook.Worksheets[0];

            // Print worksheet name
            Console.WriteLine("Worksheet: " + worksheet.Name);

            // Get number of rows and columns
            int rows = worksheet.Cells.MaxDataRow;
            int cols = worksheet.Cells.MaxDataColumn;
            if (rows < 0 || cols < 0)
                throw new AppException("The spreadsheet must contain a date/time column.");
            if (cols > 1)
                throw new AppException("The spreadsheet must contain only date/time and task columns.");

            semaphoreObject.Wait();
            try
            {
                var tasks = GetTasksArray().Concat(GetGroupTasksArray()).ToHashSet();
                var timeSlots = new List<(DateTime Date, TimeSlotTasks Slot)>();
                for (int row = 0; row <= rows; row++)
                {
                    var value = worksheet.Cells[row, 0].Value;
                    var tasksValue = worksheet.Cells[row, 1].Value;
                    if (row == 0 && value is string header &&
                        string.Equals(header.Trim(), "Date", StringComparison.OrdinalIgnoreCase) &&
                        (tasksValue == null || tasksValue is string taskHeader &&
                            (string.IsNullOrWhiteSpace(taskHeader) || string.Equals(taskHeader.Trim(), "Tasks", StringComparison.OrdinalIgnoreCase))))
                        continue;
                    if ((value == null || value is string dateText && string.IsNullOrWhiteSpace(dateText)) &&
                        (tasksValue == null || tasksValue is string taskText && string.IsNullOrWhiteSpace(taskText)))
                        continue;
                    DateTime dateTime;
                    if (value is DateTime date)
                    {
                        dateTime = date;
                    }
                    else if (value is string text && DateTime.TryParseExact(text.Trim(), ConstantsDefined.DateTimeFormat,
                        CultureInfo.InvariantCulture, DateTimeStyles.None, out var parsed))
                    {
                        dateTime = parsed;
                    }
                    else
                    {
                        throw new AppException($"Invalid date at row {row + 1}. Use an Excel date/time or {ConstantsDefined.DateTimeFormat}.");
                    }

                    var functionsStr = tasksValue as string;
                    string[] functions = (functionsStr ?? string.Empty).Split((char[])null, StringSplitOptions.RemoveEmptyEntries);

                    foreach (var function in functions)
                    {
                        if (!tasks.Contains(function))
                            throw new AppException($"UserFunction '{function}' invalid at row {row + 1}");
                    }

                    timeSlots.Add((dateTime, new TimeSlotTasks
                    {
                        Date = dateTime.ToString(ConstantsDefined.DateTimeFormat, CultureInfo.InvariantCulture),
                        Tasks = String.Join(" ", functions)
                    }));
                }

                if (timeSlots.Count == 0)
                    throw new AppException("The spreadsheet must contain at least one time slot.");

                using (IDbContextTransaction transaction = _context.Database.BeginTransaction())
                {
                    _context.TimeSlotsTasks.RemoveRange(_context.TimeSlotsTasks.ToArray());
                    _context.TimeSlotsTasks.AddRange(timeSlots.OrderBy(slot => slot.Date).Select(slot => slot.Slot));
                    _context.SaveChanges();
                    transaction.Commit();
                }
            }
            catch (Exception ex)
            {
                log.LogError(ex, "Error occurred in ImportTimeSlotsTasks:");
                throw;
            }
            finally
            {
                semaphoreObject.Release();
            }
        }

        public IEnumerable<AccountResponse> DeleteAllUserAccounts()
        {
            log.LogInformation("DeleteAllUserAccounts before locking");
            semaphoreObject.Wait();

            try
            {
                using var transaction = _context.Database.BeginTransaction();
                try
                {
                    var accounts = LoadAccountsForDeletion();
                    var deletingIds = accounts.Where(account => account.Role != Role.Admin).Select(account => account.Id).ToHashSet();
                    DeleteAccountsAndDetachRelationships(accounts, deletingIds);
                    var remaining = _mapper.Map<IList<AccountResponse>>(accounts.Where(account => !deletingIds.Contains(account.Id)).ToList());
                    transaction.Commit();
                    return remaining;
                }
                catch
                {
                    transaction.Rollback();
                    _context.ChangeTracker.Clear();
                    throw;
                }
            }
            finally
            {
                semaphoreObject.Release();
                log.LogInformation("DeleteAllUserAccounts after locking");
            }
        }

        public class CustomEqualityComparer<T> : IEqualityComparer<T>
        {
            public CustomEqualityComparer(Func<T, T, bool> comparison)
            {
                this.Comparison = comparison;
            }

            public bool Equals(T x, T y)
            {
                return Comparison(x, y);
            }

            public int GetHashCode(T obj)
            {
                return obj.GetHashCode();
            }

            public static IEqualityComparer<T> Create(Func<T, T, bool> comparison)
            {
                return new CustomEqualityComparer<T>(comparison);
            }

            private readonly Func<T, T, bool> Comparison;
        }
        public bool IsValidTimeFormat(string input, out TimeSpan intervalVal)
        {
            //TimeSpan dummyOutput;
            return TimeSpan.TryParse(input, out intervalVal);
        }

        public Boolean GetAutoEmail()
        {
            log.LogInformation("GetAutoEmail before locking");
            semaphoreObject.Wait();

            using (IDbContextTransaction transaction = _context.Database.BeginTransaction())
            {
                try
                {
                    var systemInformation = _context.SystemInformation.ToList().FirstOrDefault();
                    _context.Entry(systemInformation).Reload();
                    var retval = systemInformation.autoEmail;
                    return retval;

                }
                catch (Exception ex)
                {
                    transaction.Rollback();
                    Console.WriteLine(Thread.CurrentThread.Name + "Error occurred.");
                    log.LogError(ex, Thread.CurrentThread.Name + "Error occurred in GetAutoEmail:");
                    throw;
                }
                finally
                {
                    semaphoreObject.Release();
                    log.LogInformation("GetAutoEmail after locking");
                }
            }
        }

        public Boolean SetAutoEmail(Boolean autoEmail)
        {
            log.LogInformation("SetAutoEmail before locking");
            semaphoreObject.Wait();

            using (IDbContextTransaction transaction = _context.Database.BeginTransaction())
            {
                try
                {
                    var systemInformation = _context.SystemInformation.ToList().FirstOrDefault();
                    systemInformation.autoEmail = autoEmail;
                    _context.SaveChanges();
                    transaction.Commit();
                    return systemInformation.autoEmail;
                }
                catch (Exception ex)
                {
                    transaction.Rollback();
                    Console.WriteLine(Thread.CurrentThread.Name + "Error occurred.");
                    log.LogError(ex, Thread.CurrentThread.Name + "Error occurred in SetAutoEmail:");
                    ExceptionDispatchInfo.Throw(ex);
                    throw;
                }
                finally
                {
                    semaphoreObject.Release();
                    log.LogInformation("SetAutoEmail after locking");
                }
            }
        }

        public void SendRemindingEmail4Functions()
        {
            log.LogInformation("SendRemindingEmail4Functions before locking");
            semaphoreObject.Wait();

            using (IDbContextTransaction transaction = _context.Database.BeginTransaction())
            {
                try
                {
                    log.LogDebug("\n");
                    var accountAll = _context.Accounts.Include(x => x.UserFunctions).Include(x => x.Schedules).ToList();

                    IEnumerable<Account> query = accountAll.TakeWhile((a) => a.UserFunctions != null);
                    foreach (var a in accountAll)
                    {
                        foreach (var s in a.Schedules)
                        {
                            string clientTimeZoneId = _configuration["AppSettings:ClientTimeZoneId"];
                            DateTime scheduleDate = DateTime.Parse(s.Date);

                            DateTime dt = DateTime.Now;
                            DateTime now = dt;
                            log.LogDebug("scheduleDate {0} now {1}",
                                scheduleDate,
                                now);

                            log.LogDebug("Schedule `{0}` is now {1} days ahead of execution (negative means it's over)",
                                s.Date,
                                (scheduleDate - now).TotalMilliseconds / (1000 * 60 * 60 * 24));

                            if ((scheduleDate - now) < WEEK_TIMEOUT && a.NotifyWeekBefore == true && s.NotifiedWeekBefore == false)
                            {
                                string message = $@"This is a weekly reminder that <row>{a.FirstName} {a.LastName}</row> is scheduled to attend their duties.";
                                string subject = $@"Reminder: {a.FirstName} {a.LastName} is {s.UserFunction} on {scheduleDate.ToString(ConstantsDefined.DateTimeFormat)}";
                                if (TrySendReminder(a.Email, subject, message))
                                {
                                    s.NotifiedWeekBefore = true;
                                    log.LogDebug("Schedule ready for week ahead of reminder for an account is: {0} {1} {2}", a.FirstName, a.LastName, a.Email);
                                }
                            }
                            if ((scheduleDate - now) < THREE_DAYS_TIMEOUT && a.NotifyThreeDaysBefore == true && s.NotifiedThreeDaysBefore == false)
                            {
                                string message = $@"This is a three-day reminder that <row>{a.FirstName} {a.LastName}</row> is scheduled to attend their duties.";
                                string subject = $@"Reminder: {a.FirstName} {a.LastName} is {s.UserFunction} on {scheduleDate.ToString(ConstantsDefined.DateTimeFormat)}";
                                if (TrySendReminder(a.Email, subject, message))
                                {
                                    s.NotifiedThreeDaysBefore = true;
                                    log.LogDebug("Schedule ready for 3 days ahead of reminder for an account is: {0} {1} {2}", a.FirstName, a.LastName, a.Email);
                                }
                            }
                            _context.Accounts.Update(a);
                            _context.SaveChanges();
                        }
                    }
                    transaction.Commit();
                }
                catch (Exception ex)
                {
                    transaction.Rollback();
                    log.LogError(ex, Thread.CurrentThread.Name + "Error occurred in SendRemindingEmail4Functions:");
                    Console.WriteLine(Thread.CurrentThread.Name + "Error occurred.");
                    if (ex.GetType() == typeof(DbUpdateConcurrencyException))
                    {
                        var dbUCException = (DbUpdateConcurrencyException)ex;
                        foreach (var entry in dbUCException.Entries)
                        {
                            if (entry.Entity is Schedule)
                            {
                                var proposedValues = entry.CurrentValues;
                                var databaseValues = entry.GetDatabaseValues();

                                foreach (var property in proposedValues.Properties)
                                {
                                    var proposedValue = proposedValues[property];
                                    var databaseValue = databaseValues[property];

                                    // TODO: decide which value should be written to database
                                    // proposedValues[property] = <value to be saved>;
                                }

                                // Refresh original values to bypass next concurrency check
                                entry.OriginalValues.SetValues(databaseValues);
                            }
                            else
                            {
                                throw new NotSupportedException(
                                    "Don't know how to handle concurrency conflicts for "
                                    + entry.Metadata.Name);
                            }
                        }
                    }
                    //throw; // for now
                }
                finally
                {
                    semaphoreObject.Release();
                    log.LogInformation("SendRemindingEmail4Functions after locking");
                }
            }
        }

        private bool TrySendReminder(string to, string subject, string body)
        {
            try
            {
                var sent = _emailService.SendEmailAsync(to, subject, body).GetAwaiter().GetResult();
                if (!sent) log.LogWarning("Reminder email was not accepted by the provider.");
                return sent;
            }
            catch (HttpStatusException ex)
            {
                log.LogWarning("Reminder email failed with {ErrorCode}; it can be retried later.", ex.ErrorCode);
                return false;
            }
        }

        // MFA Implementation Methods

        public async Task<MfaResponse> AuthenticateWithMfaAsync(AuthenticateRequest model, string ipAddress)
        {
            try
            {
                log.LogInformation("Authenticating user with MFA {0}", model.Email);
                semaphoreObject.Wait();

                var account = await _context.Accounts
                    .Include(x => x.RefreshTokens)
                    .SingleOrDefaultAsync(x => x.Email == model.Email && x.DOB == model.Dob);

                if (account == null || !account.IsVerified || !BC.Verify(model.Password, account.PasswordHash))
                    throw new AppException("Email, DOB or password is incorrect");

                // Check if MFA is enabled for this account
                if (account.MfaEnabled && !string.IsNullOrEmpty(account.PhoneNumber))
                {
                    // Send MFA code via SMS
                    var codeSent = await _mfaService.SendMfaCodeViaSmsAsync(account.Id, account.PhoneNumber);

                    if (!codeSent)
                    {
                        log.LogError("Failed to send MFA code to user {0}", account.Id);
                        throw new AppException("Failed to send verification code. Please try again.");
                    }

                    // Generate a temporary token for MFA verification
                    var tempToken = generateJwtToken(account, isTemp: true);

                    log.LogInformation("MFA code sent to user {0}", account.Email);

                    return new MfaResponse
                    {
                        MfaRequired = true,
                        Message = "Verification code sent to your registered phone number",
                        TempToken = tempToken
                    };
                }
                else
                {
                    // MFA not enabled, proceed with regular authentication
                    log.LogInformation("MFA not enabled for user {0}, proceeding with regular auth", account.Email);

                    var jwtToken = generateJwtToken(account);
                    var refreshToken = generateRefreshToken(ipAddress);
                    account.RefreshTokens.Add(refreshToken);
                    removeOldRefreshTokens(account);

                    _context.Update(account);
                    await _context.SaveChangesAsync();

                    var response = _mapper.Map<MfaResponse>(account);
                    response.JwtToken = jwtToken;
                    response.RefreshToken = refreshToken.Token;
                    response.MfaRequired = false;
                    response.Message = "Authentication successful";

                    return response;
                }
            }
            catch (Exception ex)
            {
                log.LogError(ex, $"Error in AuthenticateWithMfaAsync for {model.Email}");
                throw;
            }
            finally
            {
                semaphoreObject.Release();
            }
        }

        public async Task<AuthenticateResponse> VerifyMfaAsync(VerifyMfaRequest model, string ipAddress)
        {
            try
            {
                log.LogInformation("Verifying MFA code for user {0}", model.Email);
                semaphoreObject.Wait();

                using (IDbContextTransaction transaction = _context.Database.BeginTransaction())
                {
                    try
                    {
                        var account = await _context.Accounts
                            .Include(x => x.RefreshTokens)
                            .SingleOrDefaultAsync(x => x.Email == model.Email && x.DOB == model.Dob);

                        if (account == null)
                            throw new AppException("Account not found");

                        // Validate the MFA code
                        var isValid = await _mfaService.ValidateMfaCodeAsync(account.Id, model.MfaCode);

                        if (!isValid)
                        {
                            log.LogWarning("Invalid MFA code for user {0}", account.Email);
                            throw new AppException("Invalid or expired verification code");
                        }

                        // MFA verification successful, generate tokens
                        var jwtToken = generateJwtToken(account);
                        var refreshToken = generateRefreshToken(ipAddress);
                        account.RefreshTokens.Add(refreshToken);
                        removeOldRefreshTokens(account);

                        _context.Update(account);
                        await _context.SaveChangesAsync();

                        var response = _mapper.Map<AuthenticateResponse>(account);
                        response.JwtToken = jwtToken;
                        response.RefreshToken = refreshToken.Token;

                        transaction.Commit();
                        log.LogInformation("MFA verification successful for user {0}", account.Email);

                        return response;
                    }
                    catch (Exception ex)
                    {
                        transaction.Rollback();
                        log.LogError(ex, $"Error in VerifyMfaAsync transaction for {model.Email}");
                        throw;
                    }
                }
            }
            catch (Exception ex)
            {
                log.LogError(ex, $"Error in VerifyMfaAsync for {model.Email}");
                throw;
            }
            finally
            {
                semaphoreObject.Release();
            }
        }

        public async Task EnableMfaAsync(string userId, string phoneNumber)
        {
            await _mfaService.EnableMfaAsync(userId, phoneNumber);
            log.LogInformation("MFA enabled for user {0}", userId);
        }

        public async Task DisableMfaAsync(string userId)
        {
            await _mfaService.DisableMfaAsync(userId);
            log.LogInformation("MFA disabled for user {0}", userId);
        }

        public bool IsMfaEnabled(string userId)
        {
            return _mfaService.IsMfaEnabled(userId);
        }

        protected void ManipulatePdf(MemoryStream src, MemoryStream dest)
        {
            PdfDocument pdfDoc = new PdfDocument(new PdfReader(src), new PdfWriter(dest));
            Document doc = new Document(pdfDoc);

            int numberOfPages = pdfDoc.GetNumberOfPages();
            for (int i = 1; i <= numberOfPages; i++)
            {
                // Write aligned text to the specified by parameters point
                doc.ShowTextAligned(new Paragraph("Page " + i + " of " + numberOfPages),
                        559, 806, i, TextAlignment.RIGHT, VerticalAlignment.TOP, 0);
            }

            doc.Close();
        }

        private const string AGENTS_2_TASKS_FORMAT = "yyyyMMddHHmm";// "dd/MMM/yyyy/h:mm";
        private const string SEPARATOR = "&";
        private const string A2T_INPUT = "a2t.txt";
        private const string A2T_OUTPUT = "a2t_result.txt";
        private const string A2T_EXE = "Agents2Tasks.exe";
        private const string CLEANER = "Cleaner";
        private readonly ILogger<AccountService> log;
        private readonly DataContext _context;
        private readonly IMapper _mapper;
        private readonly AppSettings _appSettings;
        private readonly IEmailService _emailService;
        private readonly IMfaService _mfaService;
        private readonly IHubContext<MessageHub, IMessageHubClient> _hubContext;
        private IConfiguration _configuration;
        private readonly IUserStore<Account> _userStore;
        private readonly IUserEmailStore<Account> _emailStore;
        private readonly UserManager<Account> _userManager;
        private Microsoft.AspNetCore.Hosting.IWebHostEnvironment _hostingEnvironment;

        private ScheduleDateTimeResponse GetAllDatesWithoutLock()
        {
            ScheduleDateTimeResponse response = new ScheduleDateTimeResponse();
            response.ScheduleDateTimes = new List<ScheduleDateTime>();

            var accounts = _context.Accounts;
            var accountAll = _context.Accounts.Include(x => x.Schedules).ToList();
            foreach (var item in accountAll)
            {
                foreach (var schedule in item.Schedules)
                {
                    Boolean found = false;
                    foreach (var dt in response.ScheduleDateTimes)
                    {
                        if (dt.Date == schedule.Date)
                        {
                            found = true; // DateTime already exists - break the for loop
                            break;
                        }
                    }
                    if (!found)
                    {
                        ScheduleDateTime sdt = new ScheduleDateTime();
                        sdt.Date = schedule.Date;
                        sdt.Id = schedule.ScheduleId;
                        response.ScheduleDateTimes.Add(sdt);
                    }
                }
            }
            return response;
        }

        private DateFunctionTeamResponse GetTeamsByFunctionForDateWithoutLock(string dateStr)
        {
            var accountAll = _context.Accounts.Include(x => x.Schedules).ToList();
            var dateTime = dateStr;

            var offset = TimeZoneInfo.Local.GetUtcOffset(DateTime.UtcNow);

            log.LogInformation("Date requested string {0} parsed value {1} offset {2}",
                            dateStr,
                            dateTime,
                            offset);

            DateFunctionTeamResponse response = new DateFunctionTeamResponse();
            response.DateFunctionTeams = new List<DateFunctionTeam>();

            foreach (var account in accountAll)
            {
                foreach (var schedule in account.Schedules)
                {
                    DateFunctionTeam team = null;

                    if (schedule.Date == dateTime)
                    {
                        // Find existing team for the date and function
                        foreach (var item in response.DateFunctionTeams)
                        {
                            if (schedule.Date == item.Date && item.UserFunction == schedule.UserFunction)
                            {
                                team = item;
                                break;
                            }
                        }
                        if (team == null)
                        {
                            team = new DateFunctionTeam(dateTime, schedule.UserFunction);
                            response.DateFunctionTeams.Add(team);
                        }

                        User user = _mapper.Map<User>(account);
                        user.Function = schedule.UserFunction;
                        user.UserAvailability = schedule.UserAvailability;
                        user.ScheduleGroup = schedule.ScheduleGroup;
                        team.Users.Add(user);
                    }
                }
            }
            return response;
        }

        private string[] GetTasksArray()
        {
            var tasks = _context.AgentTaskConfigs.Where(task => task.IsGroup == false).ToArray();
            return tasks.Select(task => task.AgentTaskStr).ToArray();//new List<string>();
        }

        private string[] GetGroupTasksArray()
        {
            var tasks = _context.AgentTaskConfigs.Where(task => task.IsGroup == true).ToArray();
            return tasks.Select(task => task.AgentTaskStr).ToArray();// new List<string>();
        }
        private void WriteAgents2TasksInputFile(StreamWriter resultStream)
        {
            StringBuilder outputString = new StringBuilder();

            WriteAgentRecords(outputString);
            // Output group agent
            WriteGroupAgentRecords(outputString);

            resultStream.WriteLine(outputString.ToString());
            resultStream.WriteLine("\n");

        }

        private void WriteAgentRecords(StringBuilder outputString)
        {
            // Output agent specification
            /* From conversation with James - issue #36
             * "I suggest that, instead of sprinkling the family members at random through the input, 
             * you should place them together early in the input."
             */
            var accounts = _context.Accounts.Include(x => x.UserFunctions).OrderBy(a => a.Email).ToList();
            List<KeyValuePair<string, List<Account>>> agentsSortedByFamily = SortAgentByFamily(accounts);

            foreach (var kvp in agentsSortedByFamily)
            {
                foreach (var account in kvp.Value/*accounts*/)
                {
                    if (account.Role != Role.Admin)
                    {
                        /* Write agent to task records  - See "Agent Specification" */
                        StringBuilder lineWithoutTasks = new StringBuilder();
                        // Agent name + cost
                        lineWithoutTasks.Append("a ").Append(account.Email).Append(SEPARATOR).Append(account.DOB).Append(" ").Append("1").Append(" ");

                        // Agent family
                        lineWithoutTasks.Append(account.Email);

                        /* Tasks */
                        StringBuilder taskString = new StringBuilder();

                        var arr = new ArrayList();

                        for (int i = 0; i < account.UserFunctions.Count; i++)
                        {
                            if (!arr.Contains(account.UserFunctions[i].UserFunction))
                            {
                                taskString.Append(" ").Append(account.UserFunctions[i].UserFunction);
                                //TimeSpan ts = TimeSpan.ParseExact(account.UserFunctions[i].PreferredTime, @"hh\:mm", CultureInfo.InvariantCulture);
                                //taskString.Append(" ").Append($"{ts:hhmm}");
                            }
                            arr.Add(account.UserFunctions[i].UserFunction);
                        }
                        if (taskString.Length > 0)
                        {
                            outputString.Append(lineWithoutTasks.ToString()).Append(taskString).Append("\n");
                        }
                    }
                }
            }
        }

        private List<KeyValuePair<string, List<Account>>> SortAgentByFamily(List<Account> accounts)
        {
            /* Sorted map - so the families are together and in order of number */
            var map = new Dictionary<string, List<Account>>();
            foreach (var account in accounts)
            {
                if (account.Role != Role.Admin)
                {
                    /* Retrieve family name (as a key) belonging to group task (A/B/C ect) */
                    var key = account.Email;
                    if (map.ContainsKey(key))
                    {
                        var list = map.GetValueOrDefault(key);
                        list.Add(account);
                    }
                    else
                    {
                        var l = new List<Account>();
                        l.Add(account);
                        map.Add(key, l);
                    }
                }
            }
            List<KeyValuePair<string, List<Account>>> sortedKeyValuePairs = map
                    .OrderByDescending(kvp => kvp.Value.Count) // OrderByDescending if higher counts needed first
                    .ToList();

            return sortedKeyValuePairs;
        }

        private void WriteGroupAgentRecords(StringBuilder outputString)
        {
            foreach (string gt in GetGroupTasksArray())
            {
                /* groupTaskAccount e.g. "Cleaner" */
                var groupTaskAccounts = _context.Accounts
                                  .Include(x => x.UserFunctions)
                                  .Where(account => account.UserFunctions
                                                           .Any(uf => uf.UserFunction.Equals(gt)))
                                  .ToArray();

                /* Sorted map - so the groups are in the order A/B/C etc*/
                var map = new SortedDictionary<AgentTask, List<Account>>(); // Group -> List<Account>

                /* Build tree of groupAgent belonging to specific group (e.g. A/B/C or D)
                 *  a
                 *      -> asmith@gmail.com&1998-06-07
                 *      -> rejkid@gmail.com&1961-03-24
                 *      -> ismith@gmail.com&1961-07-02
                 *  b
                 *      -> awhite@gmail.com&1998-06-07
                 *      -> iblack@gmail.com&1961-07-02
                 *      -> iwhite@gmail.com&1961-07-02
                 *      -> ablack@gmail.com&1998-06-07
                 *  c
                 *      -> mwalsh@gmail.com&2010-01-01
                 *  d
                 *      -> example@gmail.com&1961-03-24
                 *      
                 */
                foreach (var account in groupTaskAccounts)
                {
                    /* Retrieve Group name (as a key) belonging to group task (A/B/C ect) */
                    //var key = account.UserFunctions.Where(uf => uf.UserFunction.Equals(tg)).FirstOrDefault().Group;
                    var accountAgentTasks = account.UserFunctions.Where(uf => uf.UserFunction.Equals(gt)).ToList();
                    foreach (AgentTask agentTask in accountAgentTasks)
                    {
                        if (map.ContainsKey(agentTask))
                        {
                            var list = map.GetValueOrDefault(agentTask);
                            list.Add(account);
                        }
                        else
                        {
                            var l = new List<Account>();
                            l.Add(account);
                            map.Add(agentTask, l);
                        }
                    }
                }
                /*  Write Group Agent - see "Group Agent Specification" */
                foreach (var keyValuePair in map)
                {
                    outputString.Append("g").Append(" ").Append(keyValuePair.Key.Group).Append(" ").Append(gt);
                    /*
                     * "To obtain more efficient assignments list the more flexible agents in a group last" - 
                     * stated by James Bremner
                     */
                    keyValuePair.Value.Sort((Account a1, Account a2) =>
                    {
                        return a1.UserFunctions.Count.CompareTo(a2.UserFunctions.Count);
                    });
                    foreach (var a in keyValuePair.Value)
                    {
                        // Add agent name (agent name = email + dob)
                        outputString.Append(" ").Append(a.Email).Append(SEPARATOR).Append(a.DOB).Append(" ");
                    }
                    //TimeSpan ts = TimeSpan.ParseExact(keyValuePair.Key.PreferredTime, @"hh\:mm", CultureInfo.InvariantCulture);
                    //outputString.Append($"{ts:hhmm}");
                    outputString.Append("\n");
                }
            }
        }

        private void WriteTimeSlots2Tasks2InputFile(StreamWriter resultStream)
        {
            using (IDbContextTransaction transaction = _context.Database.BeginTransaction())
            {
                try
                {
                    var response = _context.TimeSlotsTasks.ToList();
                    StringBuilder sb = new StringBuilder();
                    foreach (var item in response)
                    {
                        sb.Append("t ");
                        DateTime dateTime = DateTime.ParseExact(item.Date, ConstantsDefined.DateTimeFormat,
                                       System.Globalization.CultureInfo.InvariantCulture);
                        sb.Append(dateTime.ToString(AGENTS_2_TASKS_FORMAT) + " ");
                        sb.Append(item.Tasks);
                        resultStream.WriteLine(sb.ToString());
                        sb.Clear();
                    }
                }
                catch (Exception ex)
                {
                    transaction.Rollback();
                    Console.WriteLine(Thread.CurrentThread.Name + "Error occurred.");
                    log.LogError(ex, Thread.CurrentThread.Name + "Error occurred in WriteTimeSlots2Tasks2InputFile:");
                    ExceptionDispatchInfo.Throw(ex);
                }
            }
        }

        private void Runa2tExeAsync(string inputfullPath, string outputfullResultPath)
        {

            string a2tExePath = System.IO.Path.Combine(Directory.GetCurrentDirectory(), A2T_EXE);

            var result = Cli.Wrap(a2tExePath)
                            .WithArguments(new[] { inputfullPath, outputfullResultPath })
                            .WithWorkingDirectory(System.IO.Path.Combine(Directory.GetCurrentDirectory()))
                            .WithValidation(CommandResultValidation.None)
                            .ExecuteAsync().GetAwaiter().GetResult()
                            ;
            log.LogInformation("Result=" + result);
            if (result.ExitCode != 0)
            {
                switch (result.ExitCode)
                {
                    case 3:
                        throw new AppException("Bad command line parameters");
                    case 10:
                        throw new AppException("Timeslot badly formatted");
                    case 11:
                        throw new AppException("Timeslots out of order");
                    case 12:
                        throw new AppException("Duplicate agent name");
                    case 13:
                        throw new AppException("Duplicate timeslot");
                    case 14:
                        throw new AppException("Cannot open output file");
                    case 15:
                        throw new AppException("Cannot open input file");
                    case 16:
                        throw new AppException("Unit test failed");
                    case 17:
                        throw new AppException("Timeslot conversion overflow");
                    case 20:
                        throw new AppException("Cannot parse timeslot timestamp");
                    case 21:
                        throw new AppException("Cannot open log file");
                    case 22:
                        throw new AppException("No timeslots specified");
                    case 23:
                        throw new AppException("Duplicate group member");
                    case 25:
                        throw new AppException("Unspecified group member");
                    default:
                        throw new AppException("Unknown Agents2Tasks Error");
                }
            }
        }

        private void CreateSchedulesFromOutput(string outputFile)
        {
            //log.LogInformation("CreateSchedulesFromOutput before locking");
            //semaphoreObject.Wait();

            using (IDbContextTransaction transaction = _context.Database.BeginTransaction())
            {
                try
                {
                    using (var resultStream = new StreamReader(outputFile))
                    {
                        string line;
                        while ((line = resultStream.ReadLine()) != null)
                        {
                            line.Trim();
                            if (line.StartsWith("A"))
                            {
                                log.LogInformation("Read: " + line);
                                if (line.Contains("_group"))
                                {
                                    // This is lead agent name - skip it - see "File format" documentation by James Bremner
                                    continue;
                                }

                                var lineComponents = line.Split(" ");

                                Debug.Assert(lineComponents.Length >= 5);
                                var dateStr = DateTime.ParseExact(lineComponents[1], AGENTS_2_TASKS_FORMAT,
                                                        CultureInfo.InvariantCulture).ToString(ConstantsDefined.DateTimeFormat);

                                string[] accountComponents;
                                string emailStr;
                                string dobStr;
                                var functionStr = string.Empty;
                                var groupStr = string.Empty;
                                if (lineComponents.Length >= 7) // e.g. Cleaner/Welcomer ect
                                {
                                    // 7 element record
                                    groupStr = lineComponents[4];
                                    functionStr = lineComponents[6];
                                    accountComponents = lineComponents[2].Split("&");
                                    emailStr = accountComponents[0];
                                    dobStr = accountComponents[1];
                                }
                                else
                                {
                                    Debug.Assert(lineComponents.Length == 5);
                                    // 5 element record
                                    functionStr = lineComponents[4];
                                    accountComponents = lineComponents[2].Split("&");
                                    emailStr = accountComponents[0];
                                    dobStr = accountComponents[1];
                                }

                                Account account = _context.Accounts.Include(x => x.Schedules).Include(x => x.UserFunctions).SingleOrDefault(x => x.Email == emailStr && x.DOB == dobStr);
                                Debug.Assert(account != null, "Record not found");

                                Console.WriteLine($"{dateStr}");

                                Schedule schedule = new Schedule
                                {
                                    Date = dateStr,
                                    Email = emailStr,
                                    ScheduleGroup = groupStr.Length != 0 ? groupStr : account.UserFunctions.Where(uf => uf.UserFunction.Equals(functionStr)).FirstOrDefault().Group,
                                    UserFunction = functionStr,
                                    Dob = dobStr,
                                };
                                account.Schedules.Add(schedule);
                                _context.Accounts.Update(account);
                            }
                        }
                    }

                    _context.SaveChanges();
                    transaction.Commit();
                    //Thread.Sleep(1000 * 30);
                }
                catch (Exception ex)
                {
                    transaction.Rollback();
                    Console.WriteLine(Thread.CurrentThread.Name + "Error occurred.");
                    log.LogError(ex, Thread.CurrentThread.Name + "Error occurred in CreateSchedulesFromOutput:");
                    ExceptionDispatchInfo.Throw(ex);
                }
                finally
                {
                    //semaphoreObject.Release();
                    //log.LogInformation("CreateSchedulesFromOutput after locking");
                }
            }
        }

        private void PopulateUsers(string path, bool useTestPassword)
        {
            var workbook = new Workbook(path);
            var worksheet = workbook.Worksheets[0];
            if (worksheet.Cells.MaxDataRow < 0)
                throw new AppException("The account spreadsheet is empty.");
            var user2Functions = new Dictionary<string, List<AgentTask>>();
            var importedRows = new Dictionary<int, Account>();
            var importedRelationships = new Dictionary<string, (string ParentId, string SpouseId)>();
            var firstDataRow = 0;
            if (string.Equals(worksheet.Cells[0, 0].StringValue?.Trim(), "Title", StringComparison.OrdinalIgnoreCase))
            {
                var headers = new[] { "Title", "First Name", "Last Name", "Email", "Phone Number", "Date of Birth", "Password", "Tasks", "Team Group", "Parent Row", "Spouse Row" };
                for (var column = 0; column < headers.Length; column++)
                {
                    var cell = worksheet.Cells[0, column];
                    if (cell.IsFormula || !string.Equals(cell.StringValue?.Trim(), headers[column], StringComparison.OrdinalIgnoreCase))
                        throw new AppException($"The account spreadsheet header in column {column + 1} must be '{headers[column]}'.");
                }
                firstDataRow = 1;
            }

            for (int row = firstDataRow; row <= worksheet.Cells.MaxDataRow; row++)
            {
                var isEmpty = true;
                for (int col = 0; col <= worksheet.Cells.MaxDataColumn; col++)
                {
                    var cell = worksheet.Cells[row, col];
                    var value = cell.Value;
                    if (cell.IsFormula || (value != null && (value is not string text || !string.IsNullOrWhiteSpace(text))))
                    {
                        isEmpty = false;
                        break;
                    }
                }
                if (isEmpty) continue;

                var emailCell = worksheet.Cells[row, 3];
                var dobCell = worksheet.Cells[row, 5];
                if (!emailCell.IsFormula && !dobCell.IsFormula && emailCell.Value is string email && dobCell.Value is DateTime dob)
                {
                    var normalizedAdminEmail = email.Trim().ToUpperInvariant();
                    var dateOfBirth = dob.ToString(ConstantsDefined.DateFormat, CultureInfo.InvariantCulture);
                    var administrator = _context.Accounts.SingleOrDefault(account => account.Role == Role.Admin &&
                        account.Email != null && account.Email.ToUpper() == normalizedAdminEmail && account.DOB == dateOfBirth);
                    if (administrator != null)
                    {
                        var firstName = worksheet.Cells[row, 1].StringValue?.Trim();
                        var lastName = worksheet.Cells[row, 2].StringValue?.Trim();
                        if (!string.Equals(administrator.FirstName, firstName, StringComparison.OrdinalIgnoreCase) ||
                            !string.Equals(administrator.LastName, lastName, StringComparison.OrdinalIgnoreCase))
                            throw new AppException($"Row {row + 1}: Another account already uses this email and date of birth.");
                        importedRows.Add(row + 1, administrator);
                        continue;
                    }
                }

                var functions = new List<AgentTask>();
                var request = new CreateRequest { Role = Role.User.ToString() };
                CreateUser(worksheet, Math.Max(worksheet.Cells.MaxDataColumn, 6), row, request, functions, useTestPassword);
                foreach (string groupTask in GetGroupTasksArray())
                {
                    var function = functions.SingleOrDefault(item => item.UserFunction.Equals(groupTask));
                    if (function != null && function.Group.Trim().Length == 0)
                        throw new AppException($"Group task {function.UserFunction} at row {row + 1} has not defined Team Group");
                }

                var parent = ResolveImportedRelation(worksheet, row, 9, "parent", importedRows);
                var spouse = ResolveImportedRelation(worksheet, row, 10, "spouse", importedRows);
                var normalizedEmail = request.Email.ToUpperInvariant();
                var account = _context.Accounts.Include(item => item.UserFunctions)
                    .SingleOrDefault(item => item.Email != null && item.Email.ToUpper() == normalizedEmail && item.DOB == request.Dob);
                if (account == null)
                {
                    if (spouse != null)
                    {
                        var spouseError = ValidateSpouseAccount(spouse.Id);
                        if (spouseError != null) throw new AppException($"Row {row + 1}: {spouseError}");
                        if (spouse.SpouseAccountId != null)
                            throw new AppException($"Row {row + 1}: The spouse already has a spouse.");
                    }
                    var duplicateError = ValidateAccountEmail(request.Email, request.Dob, parentId: parent?.Id, spouseId: spouse?.Id);
                    if (duplicateError != null) throw new AppException($"Row {row + 1}: {duplicateError}");
                    request.ParentAccountId = parent?.Id;
                    account = _mapper.Map<Account>(request);
                    account.Created = DateTime.UtcNow;
                    account.Verified = DateTime.UtcNow;
                    account.PasswordHash = BC.HashPassword(request.Password);
                    account.UserFunctions = new List<AgentTask>();
                    account.Schedules = new List<Schedule>();
                    var result = _userManager.CreateAsync(account).GetAwaiter().GetResult();
                    if (!result.Succeeded)
                        throw new AppException($"Row {row + 1}: {string.Join("; ", result.Errors.Select(error => error.Description))}");
                    if (spouse != null)
                    {
                        SetSpouse(account, spouse.Id);
                        _context.SaveChanges();
                    }
                }
                else
                {
                    if (!string.Equals(account.FirstName, request.FirstName, StringComparison.OrdinalIgnoreCase) ||
                        !string.Equals(account.LastName, request.LastName, StringComparison.OrdinalIgnoreCase))
                        throw new AppException($"Row {row + 1}: Another account already uses this email and date of birth.");
                    if (parent != null && account.ParentAccountId != parent.Id)
                        throw new AppException($"Row {row + 1}: Parent conflicts with the existing account.");
                    if (spouse != null && account.SpouseAccountId != spouse.Id)
                        throw new AppException($"Row {row + 1}: Spouse conflicts with the existing account.");
                }

                var relationships = (ParentId: parent?.Id, SpouseId: spouse?.Id);
                if (importedRelationships.TryGetValue(account.Id, out var previousRelationships))
                {
                    if (previousRelationships.ParentId != relationships.ParentId)
                        throw new AppException($"Row {row + 1}: Parent reference must be consistent across rows for the same account.");
                    if (previousRelationships.SpouseId != relationships.SpouseId)
                        throw new AppException($"Row {row + 1}: Spouse reference must be consistent across rows for the same account.");
                }
                else
                {
                    importedRelationships.Add(account.Id, relationships);
                }

                importedRows.Add(row + 1, account);
                account.UserFunctions.AddRange(functions);
                if (!user2Functions.TryGetValue(account.Id, out var previousFunctions))
                    user2Functions.Add(account.Id, previousFunctions = new List<AgentTask>());
                previousFunctions.AddRange(functions);
                CheckGroupAgentPreferredTimeConsistent(user2Functions, row);
                _context.Accounts.Update(account);
            }
            if (importedRows.Count == 0)
                throw new AppException("The account spreadsheet is empty.");
            if (!importedRows.Values.Any(account => account.Role != Role.Admin))
                throw new AppException("The account spreadsheet contains no non-administrator accounts to import.");
            ImportUnavailability(workbook, importedRows);
            _context.SaveChanges();
        }

        private void ImportUnavailability(Workbook workbook, Dictionary<int, Account> importedRows)
        {
            Worksheet worksheet = null;
            for (var index = 0; index < workbook.Worksheets.Count; index++)
            {
                if (string.Equals(workbook.Worksheets[index].Name, "Unavailability", StringComparison.OrdinalIgnoreCase))
                {
                    worksheet = workbook.Worksheets[index];
                    break;
                }
            }
            if (worksheet == null) return;

            var headers = new[] { "User Row", "Start", "End" };
            for (var column = 0; column < headers.Length; column++)
            {
                if (!string.Equals(worksheet.Cells[0, column].StringValue?.Trim(), headers[column], StringComparison.OrdinalIgnoreCase))
                    throw new AppException("The Unavailability worksheet must have User Row, Start, and End headers in columns A-C.");
            }

            var importedPeriods = new List<(int UserRow, string Start, string End, int WorksheetRow)>();
            for (var row = 1; row <= worksheet.Cells.MaxDataRow; row++)
            {
                var cells = new[] { worksheet.Cells[row, 0], worksheet.Cells[row, 1], worksheet.Cells[row, 2] };
                if (cells.All(cell => !cell.IsFormula && (cell.Value == null || cell.Value is string text && string.IsNullOrWhiteSpace(text))))
                    continue;
                if (cells[0].IsFormula)
                    throw new AppException($"Unavailability row {row + 1}: formulas are not supported.");

                var userRowValue = cells[0].StringValue?.Trim();
                if (!int.TryParse(userRowValue, NumberStyles.None, CultureInfo.InvariantCulture, out var userRow) || userRow < 1)
                    throw new AppException($"Unavailability row {row + 1}: User Row must be a positive Users worksheet row number.");
                if (!importedRows.TryGetValue(userRow, out var account))
                    throw new AppException($"Unavailability row {row + 1}: User Row {userRow} does not refer to an account row in Users.");
                if (account.Role == Role.Admin) continue;
                if (cells.Skip(1).Any(cell => cell.IsFormula))
                    throw new AppException($"Unavailability row {row + 1}: formulas are not supported.");

                var start = ReadImportedUnavailabilityDate(cells[1], row + 1, "Start");
                var end = ReadImportedUnavailabilityDate(cells[2], row + 1, "End");
                if (start >= end)
                    throw new AppException($"Unavailability row {row + 1}: End must be after Start.");
                importedPeriods.Add((userRow,
                    start.ToString("yyyy-MM-dd'T'HH:mm", CultureInfo.InvariantCulture),
                    end.ToString("yyyy-MM-dd'T'HH:mm", CultureInfo.InvariantCulture), row + 1));
            }

            var resolvedPeriods = new List<UnavailabilityPeriod>();
            foreach (var period in importedPeriods)
            {
                if (!importedRows.TryGetValue(period.UserRow, out var account))
                    throw new AppException($"Unavailability row {period.WorksheetRow}: User Row {period.UserRow} does not refer to an account row in Users.");
                resolvedPeriods.Add(new UnavailabilityPeriod { AccountId = account.Id, Start = period.Start, End = period.End });
            }

            var importedAccountIds = importedRows.Values.Where(account => account.Role != Role.Admin).Select(account => account.Id).Distinct().ToArray();
            var existingPeriods = _context.UnavailabilityPeriods
                .Where(period => importedAccountIds.Contains(period.AccountId))
                .ToArray();
            _context.UnavailabilityPeriods.RemoveRange(existingPeriods);
            _context.UnavailabilityPeriods.AddRange(resolvedPeriods);
        }

        private static DateTime ReadImportedUnavailabilityDate(Aspose.Cells.Cell cell, int row, string field)
        {
            if (cell.Value is DateTime date)
                return date;

            var value = cell.StringValue?.Trim();
            if (DateTime.TryParseExact(value, "yyyy-MM-dd'T'HH:mm", CultureInfo.InvariantCulture, DateTimeStyles.None, out var parsed))
                return parsed;
            throw new AppException($"Unavailability row {row}: {field} must use yyyy-MM-dd'T'HH:mm format.");
        }

        private static Account ResolveImportedRelation(Worksheet worksheet, int row, int column, string relation, Dictionary<int, Account> importedRows)
        {
            var value = worksheet.Cells[row, column].StringValue?.Trim();
            if (string.IsNullOrEmpty(value)) return null;
            if (!int.TryParse(value, NumberStyles.None, CultureInfo.InvariantCulture, out var reference) ||
                !importedRows.TryGetValue(reference, out var account))
                throw new AppException($"Row {row + 1}: The {relation} must reference an earlier spreadsheet row number.");
            return account;
        }

        private void CheckGroupAgentPreferredTimeConsistent(Dictionary<string, List<AgentTask>> user2Functions, int row)
        {
            foreach (string gt in GetGroupTasksArray())
            {
                var uniqueTasks = user2Functions
                .SelectMany(account => account.Value).Where(uf => uf.UserFunction.Equals(gt)).ToList()
                    .Distinct(
                    new CustomEqualityComparer<AgentTask>((agent1, agent2) =>
                    {
                        return agent1.Equals(agent2);
                    }))
                    .ToArray();

                for (int i = 0; i < uniqueTasks.Length; i++)
                {
                    /* Check that the group tasks are consistent, that is all agents within the 'group agent' have the same
                    * preferred time.
                    */

                    var tasks = user2Functions
                                .SelectMany(account => account.Value).Where(uf => uf.Equals(uniqueTasks[i])).ToArray();
                    if (tasks.Length > 1) // if we have group agent with at least two members
                    {
                        for (int j = 0; j < tasks.Length; j++)
                        {
                            if (uniqueTasks[i].PreferredTime != tasks[j].PreferredTime)
                            {
                                throw new AppException(String.Format("Group Agent {0} at row {1} has inconsistent time: {2} (Prev:{3})",
                                    tasks[j].Group,
                                    row + 1,
                                    tasks[j].PreferredTime,
                                    uniqueTasks[i].PreferredTime));
                            }
                        }
                    }
                }
            }
        }

        private void CreateUser(Worksheet worksheet, int noOfCols, int row, CreateRequest request, List<AgentTask> functions, bool useTestPassword)
        {
            AgentTask function = new AgentTask();
            // Loop through each column in selected row
            for (int col = 0; col <= noOfCols; col++)
            {
                switch (col)
                {
                    case 0:
                        {
                            request.Title = (string)worksheet.Cells[row, col].Value;
                            request.Title = (request.Title == null) ? string.Empty : request.Title.Trim();
                            if (request.Title.Length <= 0)
                                throw new AppException(String.Format("Title can't be empty at row {0}", row + 1));
                        }
                        break;
                    case 1:
                        {
                            request.FirstName = (string)worksheet.Cells[row, col].Value;
                            request.FirstName = (request.FirstName == null) ? string.Empty : request.FirstName.Trim();
                            if (request.FirstName.Length <= 0)
                                throw new AppException(String.Format("First Name can't be empty at row {0}", row + 1));
                        }
                        break;
                    case 2:
                        {
                            request.LastName = (string)worksheet.Cells[row, col].Value;
                            request.LastName = (request.LastName == null) ? string.Empty : request.LastName.Trim();
                            if (request.LastName.Length <= 0)
                                throw new AppException(String.Format("Last Name can't be empty at row {0}", row + 1));
                        }
                        break;
                    case 3:
                        {
                            try
                            {
                                request.Email = (string)worksheet.Cells[row, col].Value;
                                request.Email = (request.Email == null) ? string.Empty : request.Email.Trim();
                                MailAddress m = new MailAddress(request.Email);
                            }
                            catch (Exception)
                            {
                                throw new AppException(String.Format("Email is in wrong format at row {0}", row + 1));
                            }
                        }
                        break;
                    case 4:
                        {
                            request.PhoneNumber = (string)worksheet.Cells[row, col].Value;
                            request.PhoneNumber = (request.PhoneNumber == null) ? string.Empty : request.PhoneNumber.Trim();
                        }
                        break;
                    case 5:
                        {
                            try
                            {
                                DateTime dob = (DateTime)worksheet.Cells[row, col].Value;
                                request.Dob = dob.ToString(ConstantsDefined.DateFormat, System.Globalization.CultureInfo.InvariantCulture);
                            }
                            catch (Exception)
                            {
                                throw new AppException(String.Format("DOB is in wrong format at row {0}", row + 1));
                            }
                        }
                        break;
                    case 6:
                        {
                            request.Password = (string)worksheet.Cells[row, col].Value;
                            request.Password = (request.Password == null) ? string.Empty : request.Password.Trim();

                            request.ConfirmPassword = (string)worksheet.Cells[row, col].Value;
                            request.ConfirmPassword = (request.ConfirmPassword == null) ? string.Empty : request.ConfirmPassword.Trim();

                            if (request.Password.Length == 0 && useTestPassword)
                                request.Password = request.ConfirmPassword = "admin";
                            if (request.Password.Length == 0)
                                throw new AppException(String.Format("Password can't be empty at row {0}", row + 1));
                        }
                        break;
                    case 7: // Serve 8 as well - group string
                        {
                            var groupStr = worksheet.Cells[row, col + 1].Value == null ? String.Empty : ((string)worksheet.Cells[row, col + 1].Value).Trim();
                            // Add tasks to the user
                            var tasksStr = worksheet.Cells[row, col].Value == null ? String.Empty : ((string)worksheet.Cells[row, col].Value).Trim();

                            string[] tasks = tasksStr == string.Empty ? new string[0] : tasksStr.Split(' ');
                            tasks = tasks.Where(x => !string.IsNullOrEmpty(x)).ToArray();
                            if (tasks.Length == 0)
                            {
                                if (groupStr.Length > 0)
                                    throw new AppException($"A group requires a task at row {row + 1}.");
                                break;
                            }

                            if (groupStr.Length > 0)
                            {
                                // We are defining user for a group task
                                if (!GetGroupTasksArray().Contains(tasks[0]))
                                {
                                    throw new AppException(String.Format("Group task '{1}' must be configured in 'GroupTasks' at row {0}", row + 1, tasks[0]));
                                }
                            }
                            else if (!GetTasksArray().Contains(tasks[0]))
                            {
                                throw new AppException(String.Format("Group task '{1}' must be configured in 'Tasks' at row {0}", row + 1, tasks[0]));
                            }
                            /* There should be just one task (function e.g. "Cleaner") for group agent (account) 
                              
                                    Group: "A"
                                    UserFunction : Cleaner
                                    PreferredTime : 8:30

                                    Group: ""
                                    UserFunction : Acolyte
                                    PreferredTime : 8:30

                                    Group: ""
                                    UserFunction : Acolyte
                                    PreferredTime : 10:00
                                    Group: ""
                                    UserFunction : Reader1
                                    PreferredTime : 8:30
                                    Group: ""
                                    UserFunction : EMHC
                                    PreferredTime : 10:00
                             */
                            for (int index = 0; index < tasks.Length; index++)
                            {
                                TimeSpan intervalVal;
                                var functionStr = tasks[index];
                                if (index < (tasks.Length - 1) && IsValidTimeFormat(tasks[index + 1], out intervalVal))
                                {
                                    // We have preferred time specified
                                    index++;
                                }
                                else
                                {
                                    intervalVal = new TimeSpan(0, 0, 0);
                                }
                                AgentTask f = new AgentTask
                                {
                                    UserFunction = functionStr.Trim(),
                                    PreferredTime = $"{intervalVal:hh\\:mm}",
                                    Group = groupStr, // Group string for group task, empty string for the rest
                                };
                                if (!GetTasksArray().Contains(f.UserFunction) && !GetGroupTasksArray().Contains(f.UserFunction))
                                    throw new AppException(String.Format("User UserFunction '{1}' invalid at row {0}", row + 1, f.UserFunction));

                                foreach (var groupTask in GetGroupTasksArray())
                                {
                                    if (groupTask == f.UserFunction)
                                    {
                                        f.IsGroup = true;
                                        break;
                                    }
                                }
                                functions.Add(f);
                            }
                        }
                        break;
                    case 8:
                        break;

                    default:
                        // code block
                        break;
                }
            }
        }

        /* Private helper functions */
        private SchedulePoolElement PopFromPool(Account account, UpdateScheduleRequest item)
        {
            var schedulePoolAll = _context.SchedulePoolElements.ToList();
            SchedulePoolElement poolElement = null;
            foreach (var elem in schedulePoolAll)
            {
                // 
                string dateTime = item.Date;
                if (dateTime == elem.Date && /* account.Email == elem.Email && */ item.UserFunction == elem.UserFunction)
                {
                    poolElement = elem;
                    break;
                }
            }
            if (poolElement != null)
            {
                _context.SchedulePoolElements.Remove(poolElement);
                _context.SaveChanges();
                return poolElement;
            }
            else
            {
                return null;
            }
        }
        private void PushToPool(Account account, UpdateScheduleRequest item)
        {
            var newPoolElement = new SchedulePoolElement();
            newPoolElement = _mapper.Map<SchedulePoolElement>(item);
            newPoolElement.Email = account.Email;
            newPoolElement.ScheduleGroup = item.ScheduleGroup;
            _context.SchedulePoolElements.Add(newPoolElement);
            _context.SaveChanges();
        }
        private void SendEmail2AllRolesAndAdmins(Account a, Schedule schedule)
        {
            var accountAll = _context.Accounts.ToList();
            foreach (var account in accountAll)
            {
                var clientTimeZoneId = _appSettings.ClientTimeZoneId;
                var scheduleDate = schedule.Date;

                if (account.Role == Role.Admin)
                {
                    string message = $@"<row>{a.FirstName} {a.LastName}</row> is unable to attend their duties on " + scheduleDate;
                    string subject = $@"Warning Administrator: {account.FirstName} {account.LastName}, {schedule.UserFunction}" + " is needed";
                    _emailService.SendEmailAsync(
                        to: account.Email,
                        subject: subject,
                        body: message
                    ).GetAwaiter().GetResult();
                }

                foreach (var f in account.UserFunctions)
                {
                    if (f.UserFunction == schedule.UserFunction || f.UserFunction == schedule.UserFunction) // TODO second or to be removed
                    {
                        string message = $@"<row>{a.FirstName} {a.LastName}</row> is unable to attend their duties on " + scheduleDate;
                        string subject = $@"{account.FirstName} {account.LastName}, {f.UserFunction}" + " is needed";
                        _emailService.SendEmailAsync(
                            to: account.Email,
                            subject: subject,
                            body: message
                        ).GetAwaiter().GetResult();
                        break;
                    }
                }
            }
        }
        // helper methods

        private Account getAccount(string id)
        {
            Account account = null;
            var accountAll = _context.Accounts.Include(x => x.RefreshTokens).Include(x => x.Schedules).Include(x => x.UserFunctions)
                    .ToList();
            account = accountAll.Find(x => x.Id == id);
            if (account == null)
            {
                throw new KeyNotFoundException("Account not found");
            }
            return account;
        }

        private (RefreshToken, Account) getRefreshToken(string token)
        {

            var account = _context.Accounts.Include(x => x.RefreshTokens).SingleOrDefault(u => u.RefreshTokens.Any(t => t.Token == token));
            //var account = _context.Accounts.SingleOrDefault(u => u.RefreshTokens.Any(t => t.Token == token));
            if (account == null)
            {
                throw new AppException("Account not found for refresh token");
            }
            var refreshToken = account.RefreshTokens.Single(x => x.Token == token);
            if (!refreshToken.IsActive)
            {
                throw new AppException("Refresh token is not active");
            }
            return (refreshToken, account);
        }

        private string generateJwtToken(Account account, bool isTemp = false)
        {
            if (string.IsNullOrWhiteSpace(_appSettings.JwtSecret))
                throw new InvalidOperationException("JWT signing is not configured. Set AppSettings:JwtSecret using a secure configuration provider.");

            /*
             * Normally the JWT signature is validated on the server (in our case in JwtMiddleware),
             * when the JWT is sent back with each request (in a cookie or in the Authorization header). 
             * This is to validate that the JWT has not been altered. 
             * If the JWT was signed using a secret key, having it in the client puts the secret at risk of exposure
             * - particularly when using a browser-based client such as Angular. If the secret is compromised, 
             * it can then can be used to alter and sign a JWT with changes made.
            */
            var tokenHandler = new JwtSecurityTokenHandler();
            var key = Encoding.ASCII.GetBytes(_appSettings.JwtSecret);

            var claims = new List<Claim> { new Claim("id", account.Id.ToString()) };
            if (isTemp)
            {
                claims.Add(new Claim("temp", "true"));
            }

            var tokenDescriptor = new SecurityTokenDescriptor
            {
                Subject = new ClaimsIdentity(claims),
                Expires = isTemp ? DateTime.UtcNow.AddMinutes(10) : DateTime.UtcNow.AddMinutes(15),
                SigningCredentials = new SigningCredentials(new SymmetricSecurityKey(key), SecurityAlgorithms.HmacSha256Signature)
            };
            var token = tokenHandler.CreateToken(tokenDescriptor) as JwtSecurityToken;

            // JD
            var tokenExp = token.Claims.First(claim => claim.Type.Equals("exp")).Value;
            var ticks = long.Parse(tokenExp);
            var tokenDate = DateTimeOffset.FromUnixTimeSeconds(ticks).UtcDateTime;
            var Expires = DateTime.Now.AddMinutes(isTemp ? 10 : 15);
            log.LogInformation("JWT Next expiration date for {0} {1} is {2}", account.FirstName, account.LastName, tokenDate.ToLocalTime().ToString());
            // JD
            string jwtToken = tokenHandler.WriteToken(token);
            return jwtToken;
        }
        /* JD Test*/
        private Task<string> GetJWTToken(string user)
        {

            var now = DateTime.UtcNow;
            //constructing part 1: header.Encode()
            JwtHeader jwtHeader = new JwtHeader();
            var sha512 = new HMACSHA512();
            jwtHeader.Add("alg", sha512);
            var partOne = jwtHeader.Base64UrlEncode();

            //constructing part 2: payload.Encode  
            JwtPayload payload = new JwtPayload();
            payload.Add("sub", user);
            payload.Add("exp", ConvertToUnixTimestamp(now.AddMinutes(15)));
            payload.Add("nbf", ConvertToUnixTimestamp(now));
            payload.Add("iat", ConvertToUnixTimestamp(now));
            var partTwo = payload.Base64UrlEncode();

            //constructing part 3: HS512(part1 + "." + part2, key)
            var tobeHashed = string.Join(".", partOne, partTwo);
            var sha = new HMACSHA512(Encoding.UTF8.GetBytes(_appSettings.JwtSecret));
            var hashedByteArray = sha.ComputeHash(Encoding.UTF8.GetBytes(tobeHashed));

            //You need to base64UrlEncode the signature hash value
            var partThree = Base64UrlEncode(hashedByteArray);

            //Now construct the token
            var tokenString = string.Join(".", tobeHashed, partThree);

            //await was not used so no need for `async` keyword. Just return task
            return Task.FromResult(tokenString);
        }
        private static double ConvertToUnixTimestamp(DateTime date)
        {
            DateTime origin = new DateTime(1970, 1, 1, 0, 0, 0, 0, DateTimeKind.Utc);
            TimeSpan diff = date.ToUniversalTime() - origin;
            return Math.Floor(diff.TotalSeconds);
        }
        // from JWT spec
        private static string Base64UrlEncode(byte[] input)
        {
            var output = Convert.ToBase64String(input);
            output = output.Split('=')[0]; // Remove any trailing '='s
            output = output.Replace('+', '-'); // 62nd char of encoding
            output = output.Replace('/', '_'); // 63rd char of encoding
            return output;
        }


        private RefreshToken generateRefreshToken(string ipAddress)
        {
            return new RefreshToken
            {
                Token = randomTokenString(),
                Expires = DateTime.UtcNow.AddDays(7),
                Created = DateTime.UtcNow,
                CreatedByIp = ipAddress
            };
        }

        private void removeOldRefreshTokens(Account account)
        {
            account.RefreshTokens.RemoveAll(x =>
                !x.IsActive &&
                x.Created.AddDays(_appSettings.RefreshTokenTTL) <= DateTime.UtcNow);
        }

        private string randomTokenString()
        {
            using var rng = RandomNumberGenerator.Create();
            //using var rngCryptoServiceProvider = new RNGCryptoServiceProvider(); // OLD
            var randomBytes = new byte[40];

            rng.GetBytes(randomBytes);
            //rngCryptoServiceProvider.GetBytes(randomBytes); // OLD

            // convert random bytes to hex string
            return BitConverter.ToString(randomBytes).Replace("-", "");
        }


        private async Task SendVerificationEmail(Account user, string origin)
        {
            var normalizedOrigin = string.IsNullOrWhiteSpace(origin)
                    ? "http://localhost:4200"
                    : origin.TrimEnd('/');

            // Ensure VerificationToken is not null
            if (string.IsNullOrEmpty(user.VerificationToken))
            {
                return;
            }

            var verifyUrl = $"{normalizedOrigin}/account/verify-email?token={Uri.EscapeDataString(user.VerificationToken)}&DOB={Uri.EscapeDataString(user.DOB ?? string.Empty)}";

            await EmailHelper.SendVerificationEmailAsync(_emailService, user.Email, user.FirstName, verifyUrl);
        }

        private async Task SendPasswordResetEmail(Account user, string origin)
        {
            var normalizedOrigin = origin.TrimEnd('/');

            // Ensure ResetToken is not null
            if (string.IsNullOrEmpty(user.ResetToken))
            {
                return;
            }

            var resetUrl = $"{normalizedOrigin}/account/reset-password?token={Uri.EscapeDataString(user.ResetToken)}&DOB={System.Web.HttpUtility.UrlEncode(user.DOB)}";

            await EmailHelper.SendPasswordResetEmailAsync(_emailService, user.Email, user.FirstName, resetUrl);
        }

        private async Task SendAlreadyRegisteredEmail(string email, string origin)
        {
            var normalizedOrigin = origin.TrimEnd('/');
            var loginUrl = $"{normalizedOrigin}/account/login";
            var resetUrl = $"{normalizedOrigin}/account/forgot-password";

            await EmailHelper.SendAlreadyRegisteredEmailAsync(_emailService, email, loginUrl, resetUrl);
        }
    }
}
