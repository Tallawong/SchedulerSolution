using System;
using System.Globalization;
using System.Linq;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Logging;
using WebApi.Entities;
using WebApi.Helpers;

namespace WebApi.Controllers
{
    [ApiController]
    [Route("Accounts/{accountId}/unavailability")]
    [Authorize]
    public class UnavailabilityController : BaseController
    {
        private const string DateFormat = "yyyy-MM-dd'T'HH:mm";
        private readonly DataContext context;
        private readonly ILogger<UnavailabilityController> logger;

        public UnavailabilityController(DataContext context, ILogger<UnavailabilityController> logger)
        {
            this.context = context;
            this.logger = logger;
        }

        [HttpGet]
        public IActionResult Get(string accountId)
        {
            if (!CanAccess(accountId)) return StatusCode(403);
            if (!context.Accounts.Any(a => a.Id == accountId)) return NotFound();
            return Ok(context.UnavailabilityPeriods.AsNoTracking().Where(p => p.AccountId == accountId)
                .OrderBy(p => p.Start).ThenBy(p => p.Id).ToArray());
        }

        [HttpPost]
        public IActionResult Add(string accountId, UnavailabilityRequest request)
        {
            if (!CanAccess(accountId)) return StatusCode(403);
            if (!DateTime.TryParseExact(request.Start, DateFormat, CultureInfo.InvariantCulture, DateTimeStyles.None, out var start) ||
                !DateTime.TryParseExact(request.End, DateFormat, CultureInfo.InvariantCulture, DateTimeStyles.None, out var end) || start >= end)
                return BadRequest(new { message = "Enter a valid start and end; the end must be after the start." });
            if (!context.Accounts.Any(a => a.Id == accountId)) return NotFound();
            var period = new UnavailabilityPeriod { AccountId = accountId, Start = request.Start, End = request.End };
            context.UnavailabilityPeriods.Add(period);
            try
            {
                context.SaveChanges();
                return Ok(period);
            }
            catch (DbUpdateException ex)
            {
                logger.LogError(ex, "Unable to save unavailability for account {AccountId}", accountId);
                return StatusCode(500, new { message = "Unable to save the unavailability period." });
            }
        }

        [HttpDelete("{id:int}")]
        public IActionResult Delete(string accountId, int id)
        {
            if (!CanAccess(accountId)) return StatusCode(403);
            var period = context.UnavailabilityPeriods.SingleOrDefault(p => p.AccountId == accountId && p.Id == id);
            if (period == null) return NotFound();
            context.UnavailabilityPeriods.Remove(period);
            try
            {
                context.SaveChanges();
                return NoContent();
            }
            catch (DbUpdateException ex)
            {
                logger.LogError(ex, "Unable to delete unavailability for account {AccountId}", accountId);
                return StatusCode(500, new { message = "Unable to delete the unavailability period." });
            }
        }

        private bool CanAccess(string accountId) => Account.Id == accountId || Account.Role == Role.Admin;
    }

    public class UnavailabilityRequest
    {
        public string Start { get; set; }
        public string End { get; set; }
    }
}
