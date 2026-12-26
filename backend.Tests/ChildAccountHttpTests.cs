using System;
using System.Collections.Generic;
using System.Data.Common;
using System.IdentityModel.Tokens.Jwt;
using System.IO;
using System.Linq;
using System.Net;
using System.Net.Http;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Security.Claims;
using System.Text;
using System.Text.Json;
using System.Threading.Tasks;
using Aspose.Cells;
using Backend.Interfaces;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Hosting.Server;
using Microsoft.AspNetCore.Hosting.Server.Features;
using Microsoft.Data.Sqlite;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Diagnostics;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Hosting;
using Microsoft.IdentityModel.Tokens;
using WebApi;
using WebApi.Entities;
using WebApi.Helpers;
using Xunit;

namespace Backend.Tests;

public class ChildAccountHttpTests
{
    [Theory]
    [InlineData("Development", false, false)]
    [InlineData("Development", true, true)]
    [InlineData("Production", true, false)]
    public async Task TestPasswordImportRequiresExplicitDevelopmentOptIn(string environment, bool optIn, bool succeeds)
    {
        await using var host = await TestHost.StartAsync(environment);
        var workbook = new Workbook();
        var cells = workbook.Worksheets[0].Cells;
        for (var row = 0; row < 2; row++)
        {
            cells[row, 0].PutValue("Mx");
            cells[row, 1].PutValue(row == 0 ? "Blank" : "Supplied");
            cells[row, 2].PutValue("Example");
            cells[row, 3].PutValue(row == 0 ? "blank@example.test" : "supplied@example.test");
            cells[row, 5].PutValue(new DateTime(2000, 1, row + 1));
            var style = workbook.CreateStyle();
            style.Number = 14;
            cells[row, 5].SetStyle(style);
        }
        cells[1, 6].PutValue("supplied-password");
        var periods = workbook.Worksheets.Add("Unavailability");
        periods.Cells[0, 0].PutValue("User Row");
        periods.Cells[0, 1].PutValue("Start");
        periods.Cells[0, 2].PutValue("End");
        periods.Cells[1, 0].PutValue(1);
        periods.Cells[1, 1].PutValue("2026-10-01T08:00");
        periods.Cells[1, 2].PutValue("2026-10-01T10:00");
        using var stream = new MemoryStream();
        workbook.Save(stream, SaveFormat.Xlsx);
        using var form = new MultipartFormDataContent();
        form.Add(new ByteArrayContent(stream.ToArray()), "file", "accounts.xlsx");
        if (optIn) form.Add(new StringContent("true"), "useTestPassword");
        using var response = await host.Client.PostAsync("/accounts/upload-accounts", form, TestContext.Current.CancellationToken);
        Assert.Equal(succeeds ? HttpStatusCode.OK : HttpStatusCode.BadRequest, response.StatusCode);
        if (succeeds)
        {
            Assert.True(host.PasswordMatches("blank@example.test", "admin"));
            Assert.True(host.PasswordMatches("supplied@example.test", "supplied-password"));
            Assert.False(host.PasswordMatches("supplied@example.test", "admin"));
            Assert.Equal(1, host.PeriodCount("blank@example.test"));
        }
        else
        {
            var message = await response.Content.ReadAsStringAsync(TestContext.Current.CancellationToken);
            Assert.Contains(optIn ? "only in the Development environment" : "Password can't be empty", message);
            Assert.False(host.HasAccount("blank@example.test"));
        }
    }

    [Theory]
    [InlineData(true)]
    [InlineData(false)]
    public async Task ImportIgnoresLockedPreviousFileWithSameUploadName(bool accounts)
    {
        await using var host = await TestHost.StartAsync();
        var directory = Path.Combine(host.ContentRootPath, "Upload");
        Directory.CreateDirectory(directory);
        var filename = $"locked-import-test-{Guid.NewGuid():N}.xlsx";
        var existingPath = Path.Combine(directory, filename);
        var existingBytes = Encoding.UTF8.GetBytes("existing file");
        File.WriteAllBytes(existingPath, existingBytes);
        try
        {
            var workbook = new Workbook();
            var cells = workbook.Worksheets[0].Cells;
            if (accounts)
            {
                cells[0, 0].PutValue("Mx");
                cells[0, 1].PutValue("Imported");
                cells[0, 2].PutValue("Example");
                cells[0, 3].PutValue("imported@example.test");
                cells[0, 5].PutValue(new DateTime(2000, 1, 1));
                var dateStyle = workbook.CreateStyle();
                dateStyle.Number = 14;
                cells[0, 5].SetStyle(dateStyle);
                cells[0, 6].PutValue("password");
            }
            else
            {
                cells[0, 0].PutValue("17-09-2026 14:35");
            }
            using var workbookBytes = new MemoryStream();
            workbook.Save(workbookBytes, SaveFormat.Xlsx);
            var bytes = workbookBytes.ToArray();
            var before = Directory.GetFiles(directory, "import-*.xlsx").ToHashSet(StringComparer.OrdinalIgnoreCase);
            using (var locked = new FileStream(existingPath, FileMode.Open, FileAccess.Read, FileShare.None))
            {
                for (var attempt = 0; attempt < 2; attempt++)
                {
                    using var form = new MultipartFormDataContent();
                    form.Add(new ByteArrayContent(bytes), "file", filename);
                    using var response = await host.Client.PostAsync(accounts ? "/accounts/upload-accounts" : "/accounts/upload-timeslots", form, TestContext.Current.CancellationToken);
                    Assert.True(response.IsSuccessStatusCode, await response.Content.ReadAsStringAsync(TestContext.Current.CancellationToken));
                }
                using var invalidForm = new MultipartFormDataContent();
                invalidForm.Add(new ByteArrayContent(Encoding.UTF8.GetBytes("not a workbook")), "file", filename);
                using var invalidResponse = await host.Client.PostAsync(accounts ? "/accounts/upload-accounts" : "/accounts/upload-timeslots", invalidForm, TestContext.Current.CancellationToken);
                Assert.Equal(HttpStatusCode.BadRequest, invalidResponse.StatusCode);
            }
            using var list = await host.Client.GetAsync(accounts ? "/accounts" : "/accounts/timeslots-tasks", TestContext.Current.CancellationToken);
            Assert.Equal(HttpStatusCode.OK, list.StatusCode);
            using var json = JsonDocument.Parse(await list.Content.ReadAsStringAsync(TestContext.Current.CancellationToken));
            Assert.Contains(json.RootElement.EnumerateArray(), item => accounts
                ? item.TryGetProperty("email", out var email) && email.GetString() == "imported@example.test"
                : item.TryGetProperty("date", out var date) && date.GetString() == "17-09-2026 14:35");
            Assert.Equal(existingBytes, File.ReadAllBytes(existingPath));
            Assert.DoesNotContain(Directory.GetFiles(directory, "import-*.xlsx"), path => !before.Contains(path));
        }
        finally
        {
            File.Delete(existingPath);
        }
    }

    [Fact]
    public async Task UnavailabilityIsValidatedPrivatePersistentAndRemovedWithAccount()
    {
        await using var host = await TestHost.StartAsync();
        var account = await Create(host.Client, "unavailable");
        var other = await Create(host.Client, "other-unavailable");
        var url = $"/accounts/{account}/unavailability";
        var range = new { start = "2026-09-17T14:00", end = "2026-09-17T16:00" };
        var cancellation = TestContext.Current.CancellationToken;
        using var invalid = await host.Client.PostAsJsonAsync(url, new { start = range.end, end = range.start }, cancellation);
        Assert.Equal(HttpStatusCode.BadRequest, invalid.StatusCode);
        using var added = await host.Client.PostAsJsonAsync(url, range, cancellation);
        Assert.Equal(HttpStatusCode.OK, added.StatusCode);
        using var json = JsonDocument.Parse(await added.Content.ReadAsStringAsync(cancellation));
        var id = json.RootElement.GetProperty("id").GetInt32();
        using var list = await host.Client.GetAsync(url, cancellation);
        using var listJson = JsonDocument.Parse(await list.Content.ReadAsStringAsync(cancellation));
        Assert.Single(listJson.RootElement.EnumerateArray());
        using var accounts = await host.Client.GetAsync("/accounts", cancellation);
        using var accountsJson = JsonDocument.Parse(await accounts.Content.ReadAsStringAsync(cancellation));
        var exportedAccount = Assert.Single(accountsJson.RootElement.EnumerateArray(), item => item.GetProperty("id").GetString() == account);
        var exportedPeriods = exportedAccount.GetProperty("unavailabilityPeriods").EnumerateArray().ToArray();
        Assert.Single(exportedPeriods);
        Assert.Equal(range.start, exportedPeriods[0].GetProperty("start").GetString());
        Assert.Equal(range.end, exportedPeriods[0].GetProperty("end").GetString());
        host.SetIdentity(other);
        using var denied = await host.Client.GetAsync(url, cancellation);
        Assert.Equal(HttpStatusCode.Forbidden, denied.StatusCode);
        using var deniedDelete = await host.Client.DeleteAsync($"{url}/{id}", cancellation);
        Assert.Equal(HttpStatusCode.Forbidden, deniedDelete.StatusCode);
        host.SetIdentity(account);
        using var ownList = await host.Client.GetAsync(url, cancellation);
        Assert.Equal(HttpStatusCode.OK, ownList.StatusCode);
        using var ownDelete = await host.Client.DeleteAsync($"{url}/{id}", cancellation);
        Assert.Equal(HttpStatusCode.NoContent, ownDelete.StatusCode);
        using var readded = await host.Client.PostAsJsonAsync(url, range, cancellation);
        Assert.Equal(HttpStatusCode.OK, readded.StatusCode);
        host.SetIdentity("test-admin");
        using var deleted = await host.Client.DeleteAsync($"/accounts/{account}", cancellation);
        Assert.Equal(HttpStatusCode.OK, deleted.StatusCode);
        using var missing = await host.Client.GetAsync(url, cancellation);
        Assert.Equal(HttpStatusCode.NotFound, missing.StatusCode);
    }

    [Fact]
    public async Task AccountEndpointsBindSerializeAndGuardParentRelationships()
    {
        await using var host = await TestHost.StartAsync();
        var root = await Create(host.Client, "root");
        var nullRoot = await Create(host.Client, "nullroot", null, includeParent: true);
        var child = await Create(host.Client, "child", root, includeParent: true);

        var cancellation = TestContext.Current.CancellationToken;
        using var rootGet = await host.Client.GetAsync($"/accounts/{root}", cancellation);
        Assert.Equal(HttpStatusCode.OK, rootGet.StatusCode);
        using var rootJson = JsonDocument.Parse(await rootGet.Content.ReadAsStringAsync(cancellation));
        Assert.False(rootJson.RootElement.TryGetProperty("parentAccountId", out _));
        using var nullRootGet = await host.Client.GetAsync($"/accounts/{nullRoot}", cancellation);
        Assert.Equal(HttpStatusCode.OK, nullRootGet.StatusCode);
        using var nullRootJson = JsonDocument.Parse(await nullRootGet.Content.ReadAsStringAsync(cancellation));
        Assert.False(nullRootJson.RootElement.TryGetProperty("parentAccountId", out _));
        using var childGet = await host.Client.GetAsync($"/accounts/{child}", cancellation);
        Assert.Equal(HttpStatusCode.OK, childGet.StatusCode);
        using var childJson = JsonDocument.Parse(await childGet.Content.ReadAsStringAsync(cancellation));
        Assert.Equal(root, childJson.RootElement.GetProperty("parentAccountId").GetString());

        using var invalid = await host.Client.PostAsJsonAsync("/accounts", Payload("invalid", "missing", true), cancellation);
        Assert.Equal(HttpStatusCode.BadRequest, invalid.StatusCode);
        Assert.Contains("Parent account does not exist", await invalid.Content.ReadAsStringAsync(cancellation));

        host.SetIdentity(root);
        using var denied = await host.Client.DeleteAsync($"/accounts/{root}", cancellation);
        Assert.Equal(HttpStatusCode.BadRequest, denied.StatusCode);
        Assert.Contains("Only an administrator", await denied.Content.ReadAsStringAsync(cancellation));
        using var deniedBulk = await host.Client.DeleteAsync("/accounts/delete-all-user-accounts", cancellation);
        Assert.Equal(HttpStatusCode.Forbidden, deniedBulk.StatusCode);
        using var deniedImport = await host.Client.PostAsync("/accounts/upload-accounts", null, cancellation);
        Assert.Equal(HttpStatusCode.Forbidden, deniedImport.StatusCode);
        using var deniedList = await host.Client.GetAsync("/accounts", cancellation);
        Assert.Equal(HttpStatusCode.Forbidden, deniedList.StatusCode);
        using var ownAccount = await host.Client.GetAsync($"/accounts/{root}", cancellation);
        Assert.Equal(HttpStatusCode.OK, ownAccount.StatusCode);

        host.SetIdentity("test-admin");
        host.SetAdmin(child);
        using var bulkDelete = await host.Client.DeleteAsync("/accounts/delete-all-user-accounts", cancellation);
        Assert.Equal(HttpStatusCode.OK, bulkDelete.StatusCode);
        using var remaining = JsonDocument.Parse(await bulkDelete.Content.ReadAsStringAsync(cancellation));
        Assert.Equal(2, remaining.RootElement.GetArrayLength());
        Assert.Contains(remaining.RootElement.EnumerateArray(), account => account.GetProperty("id").GetString() == child);
        Assert.False(bulkDelete.Headers.Contains("Set-Cookie"));
        using var afterDelete = await host.Client.GetAsync("/accounts", cancellation);
        Assert.Equal(HttpStatusCode.OK, afterDelete.StatusCode);
    }

    [Fact]
    public async Task AdminCanDeleteSelectedAccountAndAllDescendants()
    {
        await using var host = await TestHost.StartAsync();
        var root = await Create(host.Client, "delete-root");
        var child = await Create(host.Client, "delete-child", root, includeParent: true);
        var grandchild = await Create(host.Client, "delete-grandchild", child, includeParent: true);
        host.SetAdmin(grandchild);
        var cancellation = TestContext.Current.CancellationToken;
        using var delete = await host.Client.DeleteAsync($"/accounts/{root}", cancellation);
        Assert.Equal(HttpStatusCode.OK, delete.StatusCode);
        using var list = await host.Client.GetAsync("/accounts", cancellation);
        Assert.Equal(HttpStatusCode.OK, list.StatusCode);
        using var json = JsonDocument.Parse(await list.Content.ReadAsStringAsync(cancellation));
        var body = json.RootElement.ToString();
        Assert.DoesNotContain(root, body);
        Assert.DoesNotContain(child, body);
        Assert.DoesNotContain(grandchild, body);
    }

    [Fact]
    public async Task FamilyMembersCanShareAnEmailWithDifferentDatesOfBirth()
    {
        await using var host = await TestHost.StartAsync();
        var parent = await Create(host.Client, "family");
        var cancellation = TestContext.Current.CancellationToken;
        var spousePayload = Payload("spouse", null, false);
        spousePayload["email"] = "family@example.test";
        spousePayload["dob"] = "02-01-2000";
        spousePayload["spouseAccountId"] = parent;
        using var spouse = await host.Client.PostAsJsonAsync("/accounts", spousePayload, cancellation);
        Assert.Equal(HttpStatusCode.OK, spouse.StatusCode);
        using var spouseJson = JsonDocument.Parse(await spouse.Content.ReadAsStringAsync(cancellation));
        Assert.Equal(parent, spouseJson.RootElement.GetProperty("spouseAccountId").GetString());

        var childPayload = Payload("child", parent, true);
        childPayload["email"] = "family@example.test";
        childPayload["dob"] = "03-01-2000";
        using var child = await host.Client.PostAsJsonAsync("/accounts", childPayload, cancellation);
        Assert.Equal(HttpStatusCode.OK, child.StatusCode);
        using var childJson = JsonDocument.Parse(await child.Content.ReadAsStringAsync(cancellation));
        Assert.Equal(parent, childJson.RootElement.GetProperty("parentAccountId").GetString());
        Assert.Equal("family@example.test", childJson.RootElement.GetProperty("email").GetString());

        var siblingPayload = Payload("sibling", parent, true);
        siblingPayload["email"] = "FAMILY@example.test";
        siblingPayload["dob"] = "04-01-2000";
        using var sibling = await host.Client.PostAsJsonAsync("/accounts", siblingPayload, cancellation);
        Assert.Equal(HttpStatusCode.OK, sibling.StatusCode);

        var unrelatedPayload = Payload("unrelated", null, false);
        unrelatedPayload["email"] = "FAMILY@example.test";
        unrelatedPayload["dob"] = "05-01-2000";
        using var unrelated = await host.Client.PostAsJsonAsync("/accounts", unrelatedPayload, cancellation);
        Assert.Equal(HttpStatusCode.BadRequest, unrelated.StatusCode);
        Assert.Contains("spouse or direct parent", await unrelated.Content.ReadAsStringAsync(cancellation));

        var other = await Create(host.Client, "other-family");
        using var rejectedUpdate = await host.Client.PutAsJsonAsync($"/accounts/{other}", new { email = "family@example.test", dob = "05-01-2000" }, cancellation);
        Assert.Equal(HttpStatusCode.BadRequest, rejectedUpdate.StatusCode);
        using var linkedUpdate = await host.Client.PutAsJsonAsync($"/accounts/{other}", new { email = "family@example.test", dob = "05-01-2000", spouseAccountId = parent }, cancellation);
        Assert.Equal(HttpStatusCode.OK, linkedUpdate.StatusCode);
    }

    [Fact]
    public async Task EmailSharingUsesDirectParentAndProspectiveSpouseWithoutChangingRejectedUpdates()
    {
        await using var host = await TestHost.StartAsync();
        var grandparent = await Create(host.Client, "grandparent");
        var parent = await Create(host.Client, "direct-parent", grandparent, true);
        var child = await Create(host.Client, "grandchild", parent, true);
        var cancellation = TestContext.Current.CancellationToken;

        using var rejectedGrandparent = await host.Client.PutAsJsonAsync($"/accounts/{child}",
            new { email = "grandparent@example.test", dob = "02-01-2000" }, cancellation);
        Assert.Equal(HttpStatusCode.BadRequest, rejectedGrandparent.StatusCode);
        var grandchildPayload = Payload("another-grandchild", parent, true);
        grandchildPayload["email"] = "grandparent@example.test";
        grandchildPayload["dob"] = "03-01-2000";
        using var rejectedGrandchild = await host.Client.PostAsJsonAsync("/accounts", grandchildPayload, cancellation);
        Assert.Equal(HttpStatusCode.BadRequest, rejectedGrandchild.StatusCode);

        using var duplicateParentDob = await host.Client.PutAsJsonAsync($"/accounts/{child}",
            new { email = "direct-parent@example.test", dob = "01-01-2000" }, cancellation);
        Assert.Equal(HttpStatusCode.BadRequest, duplicateParentDob.StatusCode);
        using var duplicateParentError = JsonDocument.Parse(await duplicateParentDob.Content.ReadAsStringAsync(cancellation));
        Assert.Equal("Another account already uses this email and date of birth. Accounts sharing an email must have different dates of birth. Please check the date of birth entered.", duplicateParentError.RootElement.GetProperty("message").GetString());
        using var parentEmail = await host.Client.PutAsJsonAsync($"/accounts/{child}",
            new { email = "direct-parent@example.test", dob = "02-01-2000" }, cancellation);
        Assert.Equal(HttpStatusCode.OK, parentEmail.StatusCode);

        var spouse = await Create(host.Client, "original-spouse");
        var accountPayload = Payload("spouse-owner", null, false);
        accountPayload["spouseAccountId"] = spouse;
        using var created = await host.Client.PostAsJsonAsync("/accounts", accountPayload, cancellation);
        Assert.Equal(HttpStatusCode.OK, created.StatusCode);
        using var createdJson = JsonDocument.Parse(await created.Content.ReadAsStringAsync(cancellation));
        var account = createdJson.RootElement.GetProperty("id").GetString()!;
        using var rejectedClear = await host.Client.PutAsJsonAsync($"/accounts/{account}",
            new { email = "original-spouse@example.test", dob = "02-01-2000", spouseAccountId = (string?)null }, cancellation);
        Assert.Equal(HttpStatusCode.BadRequest, rejectedClear.StatusCode);
        using var after = await host.Client.GetAsync($"/accounts/{account}", cancellation);
        using var afterJson = JsonDocument.Parse(await after.Content.ReadAsStringAsync(cancellation));
        Assert.Equal("spouse-owner@example.test", afterJson.RootElement.GetProperty("email").GetString());
        Assert.Equal(spouse, afterJson.RootElement.GetProperty("spouseAccountId").GetString());
        using var spouseAfter = await host.Client.GetAsync($"/accounts/{spouse}", cancellation);
        using var spouseJson = JsonDocument.Parse(await spouseAfter.Content.ReadAsStringAsync(cancellation));
        Assert.Equal(account, spouseJson.RootElement.GetProperty("spouseAccountId").GetString());
    }

    [Fact]
    public async Task LegacySharedOrMissingEmailsDoNotBlockUnrelatedUpdates()
    {
        await using var host = await TestHost.StartAsync();
        await Create(host.Client, "legacy-owner");
        var other = await Create(host.Client, "legacy-other");
        host.SetEmail(other, "legacy-owner@example.test");
        var cancellation = TestContext.Current.CancellationToken;
        using var update = await host.Client.PutAsJsonAsync($"/accounts/{other}",
            new { firstName = "Changed", dob = "02-01-2000" }, cancellation);
        Assert.Equal(HttpStatusCode.OK, update.StatusCode);
        host.SetEmail(other, null);
        using var missingEmailUpdate = await host.Client.PutAsJsonAsync($"/accounts/{other}",
            new { firstName = "Changed again", dob = "03-01-2000" }, cancellation);
        Assert.Equal(HttpStatusCode.OK, missingEmailUpdate.StatusCode);
    }

    [Fact]
    public async Task DuplicateEmailAndDateOfBirthUpdateReturnsHelpfulErrorAndKeepsAccountUnchanged()
    {
        await using var host = await TestHost.StartAsync();
        var existingId = await Create(host.Client, "existing");
        var accountId = await Create(host.Client, "other");
        var cancellation = TestContext.Current.CancellationToken;

        using var duplicateCreate = await host.Client.PostAsJsonAsync("/accounts", Payload("existing", null, false), cancellation);
        Assert.Equal(HttpStatusCode.BadRequest, duplicateCreate.StatusCode);
        var expectedMessage = "Another account already uses this email and date of birth. Accounts sharing an email must have different dates of birth. Please check the date of birth entered.";
        Assert.Contains(expectedMessage, await duplicateCreate.Content.ReadAsStringAsync(cancellation));

        using var update = await host.Client.PutAsJsonAsync($"/accounts/{accountId}",
            new { email = "existing@example.test", dob = "01-01-2000" }, cancellation);
        Assert.Equal(HttpStatusCode.BadRequest, update.StatusCode);
        using var error = JsonDocument.Parse(await update.Content.ReadAsStringAsync(cancellation));
        Assert.Equal(expectedMessage, error.RootElement.GetProperty("message").GetString());

        using var get = await host.Client.GetAsync($"/accounts/{accountId}", cancellation);
        Assert.Equal(HttpStatusCode.OK, get.StatusCode);
        using var account = JsonDocument.Parse(await get.Content.ReadAsStringAsync(cancellation));
        Assert.Equal("other@example.test", account.RootElement.GetProperty("email").GetString());

        using var differentDob = await host.Client.PutAsJsonAsync($"/accounts/{accountId}",
            new { email = "existing@example.test", dob = "02-01-2000", spouseAccountId = existingId }, cancellation);
        Assert.Equal(HttpStatusCode.OK, differentDob.StatusCode);

        using var unchanged = await host.Client.PutAsJsonAsync($"/accounts/{accountId}",
            new { dob = "02-01-2000", firstName = "Changed" }, cancellation);
        Assert.Equal(HttpStatusCode.OK, unchanged.StatusCode);

        using var duplicateDob = await host.Client.PutAsJsonAsync($"/accounts/{accountId}",
            new { dob = "01-01-2000" }, cancellation);
        Assert.Equal(HttpStatusCode.BadRequest, duplicateDob.StatusCode);
        using var dobError = JsonDocument.Parse(await duplicateDob.Content.ReadAsStringAsync(cancellation));
        Assert.Equal(expectedMessage, dobError.RootElement.GetProperty("message").GetString());

        using var after = await host.Client.GetAsync($"/accounts/{accountId}", cancellation);
        using var afterJson = JsonDocument.Parse(await after.Content.ReadAsStringAsync(cancellation));
        Assert.Equal("02-01-2000", afterJson.RootElement.GetProperty("dob").GetString());
        Assert.Equal("existing@example.test", afterJson.RootElement.GetProperty("email").GetString());
    }

    [Fact]
    public async Task UpdateReportsExpectedFailuresAndHidesUnexpectedFailures()
    {
        await using var host = await TestHost.StartAsync();
        var account = await Create(host.Client, "update-account");
        var spouse = await Create(host.Client, "update-spouse");
        var cancellation = TestContext.Current.CancellationToken;

        using var missing = await host.Client.PutAsJsonAsync("/accounts/missing", new { dob = "01-01-2000" }, cancellation);
        Assert.Equal(HttpStatusCode.NotFound, missing.StatusCode);
        using var missingJson = JsonDocument.Parse(await missing.Content.ReadAsStringAsync(cancellation));
        Assert.Equal("Account not found", missingJson.RootElement.GetProperty("message").GetString());

        using var invalidSpouse = await host.Client.PutAsJsonAsync($"/accounts/{account}", new { dob = "01-01-2000", spouseAccountId = "missing" }, cancellation);
        Assert.Equal(HttpStatusCode.BadRequest, invalidSpouse.StatusCode);
        using var spouseJson = JsonDocument.Parse(await invalidSpouse.Content.ReadAsStringAsync(cancellation));
        Assert.Equal("Spouse account does not exist", spouseJson.RootElement.GetProperty("message").GetString());

        host.InvalidateUserName(account);
        using var identityFailure = await host.Client.PutAsJsonAsync($"/accounts/{account}", new { dob = "01-01-2000", spouseAccountId = spouse }, cancellation);
        Assert.Equal(HttpStatusCode.BadRequest, identityFailure.StatusCode);
        using var identityJson = JsonDocument.Parse(await identityFailure.Content.ReadAsStringAsync(cancellation));
        Assert.Contains("username", identityJson.RootElement.GetProperty("message").GetString()!, StringComparison.OrdinalIgnoreCase);
        using var spouseGet = await host.Client.GetAsync($"/accounts/{spouse}", cancellation);
        using var spouseAfter = JsonDocument.Parse(await spouseGet.Content.ReadAsStringAsync(cancellation));
        Assert.False(spouseAfter.RootElement.TryGetProperty("spouseAccountId", out _));

        host.GuardInterceptor.FailNextCreate = true;
        using var failure = await host.Client.PutAsJsonAsync($"/accounts/{account}", new { dob = "02-01-2000" }, cancellation);
        Assert.Equal(HttpStatusCode.InternalServerError, failure.StatusCode);
        using var failureJson = JsonDocument.Parse(await failure.Content.ReadAsStringAsync(cancellation));
        Assert.Equal("Unable to update the account.", failureJson.RootElement.GetProperty("message").GetString());
        Assert.DoesNotContain("sensitive database failure", failureJson.RootElement.ToString());
        Assert.False(host.GuardInterceptor.FailNextCreate);
    }

    [Fact]
    public async Task MfaVerificationSelectsTheAccountWithMatchingEmailAndDob()
    {
        await using var host = await TestHost.StartAsync();
        var firstId = await Create(host.Client, "shared");
        var payload = Payload("second", null, false);
        payload["email"] = "shared@example.test";
        payload["dob"] = "02-01-2000";
        payload["spouseAccountId"] = firstId;
        var cancellation = TestContext.Current.CancellationToken;
        using var created = await host.Client.PostAsJsonAsync("/accounts", payload, cancellation);
        Assert.Equal(HttpStatusCode.OK, created.StatusCode);
        using var createdJson = JsonDocument.Parse(await created.Content.ReadAsStringAsync(cancellation));
        var secondId = createdJson.RootElement.GetProperty("id").GetString()!;
        Assert.NotEqual(firstId, secondId);
        var code = await host.GenerateMfaCode(secondId);

        using var missingDob = await host.Client.PostAsJsonAsync("/accounts/verify-mfa",
            new { email = "shared@example.test", mfaCode = code }, cancellation);
        Assert.Equal(HttpStatusCode.BadRequest, missingDob.StatusCode);
        using var wrongDob = await host.Client.PostAsJsonAsync("/accounts/verify-mfa",
            new { email = "shared@example.test", dob = "01-01-2000", mfaCode = code }, cancellation);
        Assert.Equal(HttpStatusCode.BadRequest, wrongDob.StatusCode);
        using var verified = await host.Client.PostAsJsonAsync("/accounts/verify-mfa",
            new { email = "shared@example.test", dob = "02-01-2000", mfaCode = code }, cancellation);
        Assert.Equal(HttpStatusCode.OK, verified.StatusCode);
        using var response = JsonDocument.Parse(await verified.Content.ReadAsStringAsync(cancellation));
        Assert.Equal(secondId, response.RootElement.GetProperty("id").GetString());
    }

    [Fact]
    public async Task SpouseEndpointsBindCreateAndPreserveOrClearPartialUpdates()
    {
        await using var host = await TestHost.StartAsync();
        var spouse = await Create(host.Client, "spouse");
        var createPayload = Payload("account", null, false);
        createPayload["spouseAccountId"] = spouse;
        using var create = await host.Client.PostAsJsonAsync("/accounts", createPayload, TestContext.Current.CancellationToken);
        var createBody = await create.Content.ReadAsStringAsync(TestContext.Current.CancellationToken);
        Assert.Equal(HttpStatusCode.OK, create.StatusCode);
        using var createdJson = JsonDocument.Parse(createBody);
        var accountId = createdJson.RootElement.GetProperty("id").GetString()!;
        Assert.Equal(spouse, createdJson.RootElement.GetProperty("spouseAccountId").GetString());

        using var omittedUpdate = await host.Client.PutAsJsonAsync($"/accounts/{accountId}", new { dob = "01-01-2000" }, TestContext.Current.CancellationToken);
        Assert.Equal(HttpStatusCode.OK, omittedUpdate.StatusCode);
        using var omittedJson = JsonDocument.Parse(await omittedUpdate.Content.ReadAsStringAsync(TestContext.Current.CancellationToken));
        Assert.Equal(spouse, omittedJson.RootElement.GetProperty("spouseAccountId").GetString());

        using var clearUpdate = await host.Client.PutAsJsonAsync($"/accounts/{accountId}", new { dob = "01-01-2000", spouseAccountId = (string?)null }, TestContext.Current.CancellationToken);
        Assert.Equal(HttpStatusCode.OK, clearUpdate.StatusCode);
        using var clearedJson = JsonDocument.Parse(await clearUpdate.Content.ReadAsStringAsync(TestContext.Current.CancellationToken));
        Assert.False(clearedJson.RootElement.TryGetProperty("spouseAccountId", out _));

        var invalidPayload = Payload("invalid-spouse", null, false);
        invalidPayload["spouseAccountId"] = "missing";
        using var invalid = await host.Client.PostAsJsonAsync("/accounts", invalidPayload, TestContext.Current.CancellationToken);
        Assert.Equal(HttpStatusCode.BadRequest, invalid.StatusCode);
        Assert.Contains("Spouse account does not exist", await invalid.Content.ReadAsStringAsync(TestContext.Current.CancellationToken));
    }

    [Fact]
    public async Task SpouseReassignmentAndChildReciprocalAreVisibleOverHttp()
    {
        await using var host = await TestHost.StartAsync();
        var parent = await Create(host.Client, "parent");
        var child = await Create(host.Client, "child", parent, true);
        var root = await Create(host.Client, "root");
        var former = await Create(host.Client, "former");
        var cancellation = TestContext.Current.CancellationToken;

        using var first = await host.Client.PutAsJsonAsync($"/accounts/{root}", new { dob = "01-01-2000", spouseAccountId = former }, cancellation);
        Assert.Equal(HttpStatusCode.OK, first.StatusCode);
        using var assign = await host.Client.PutAsJsonAsync($"/accounts/{child}", new { dob = "01-01-2000", spouseAccountId = root }, cancellation);
        Assert.Equal(HttpStatusCode.OK, assign.StatusCode);
        using var rootGet = await host.Client.GetAsync($"/accounts/{root}", cancellation);
        using var rootJson = JsonDocument.Parse(await rootGet.Content.ReadAsStringAsync(cancellation));
        Assert.Equal(child, rootJson.RootElement.GetProperty("spouseAccountId").GetString());
        using var accountsGet = await host.Client.GetAsync("/accounts", cancellation);
        Assert.Equal(HttpStatusCode.OK, accountsGet.StatusCode);
        using var accountsJson = JsonDocument.Parse(await accountsGet.Content.ReadAsStringAsync(cancellation));
        Assert.Contains(accountsJson.RootElement.EnumerateArray(), account =>
            account.GetProperty("id").GetString() == root && account.GetProperty("spouseAccountId").GetString() == child);
        Assert.Contains(accountsJson.RootElement.EnumerateArray(), account =>
            account.GetProperty("id").GetString() == child && account.GetProperty("spouseAccountId").GetString() == root);
        using var formerGet = await host.Client.GetAsync($"/accounts/{former}", cancellation);
        using var formerJson = JsonDocument.Parse(await formerGet.Content.ReadAsStringAsync(cancellation));
        Assert.False(formerJson.RootElement.TryGetProperty("spouseAccountId", out _));
        using var repeat = await host.Client.PutAsJsonAsync($"/accounts/{root}", new { dob = "01-01-2000", spouseAccountId = child }, cancellation);
        Assert.Equal(HttpStatusCode.OK, repeat.StatusCode);
        using var omitted = await host.Client.PutAsJsonAsync($"/accounts/{root}", new { dob = "01-01-2000" }, cancellation);
        Assert.Equal(HttpStatusCode.OK, omitted.StatusCode);
        using var omittedJson = JsonDocument.Parse(await omitted.Content.ReadAsStringAsync(cancellation));
        Assert.Equal(child, omittedJson.RootElement.GetProperty("spouseAccountId").GetString());
        using var clear = await host.Client.PutAsJsonAsync($"/accounts/{root}", new { dob = "01-01-2000", spouseAccountId = (string?)null }, cancellation);
        Assert.Equal(HttpStatusCode.OK, clear.StatusCode);
        using var childGet = await host.Client.GetAsync($"/accounts/{child}", cancellation);
        using var childJson = JsonDocument.Parse(await childGet.Content.ReadAsStringAsync(cancellation));
        Assert.False(childJson.RootElement.TryGetProperty("spouseAccountId", out _));
    }

    [Fact]
    public async Task NonAdminsCannotSetOrClearSpousesButCanOmitSpouseFields()
    {
        await using var host = await TestHost.StartAsync();
        var spouse = await Create(host.Client, "spouse");
        var createPayload = Payload("account", null, false);
        createPayload["spouseAccountId"] = spouse;
        using var createAsAdmin = await host.Client.PostAsJsonAsync("/accounts", createPayload, TestContext.Current.CancellationToken);
        Assert.Equal(HttpStatusCode.OK, createAsAdmin.StatusCode);
        using var createdJson = JsonDocument.Parse(await createAsAdmin.Content.ReadAsStringAsync(TestContext.Current.CancellationToken));
        var accountId = createdJson.RootElement.GetProperty("id").GetString()!;

        host.SetIdentity(accountId);

        using var createWithoutSpouse = await host.Client.PostAsJsonAsync("/accounts", Payload("user-create-without-spouse", null, false), TestContext.Current.CancellationToken);
        Assert.Equal(HttpStatusCode.OK, createWithoutSpouse.StatusCode);

        var unauthorizedCreatePayload = Payload("user-create-with-spouse", null, false);
        unauthorizedCreatePayload["spouseAccountId"] = spouse;
        using var rejectedCreate = await host.Client.PostAsJsonAsync("/accounts", unauthorizedCreatePayload, TestContext.Current.CancellationToken);
        Assert.Equal(HttpStatusCode.Unauthorized, rejectedCreate.StatusCode);
        using var createError = JsonDocument.Parse(await rejectedCreate.Content.ReadAsStringAsync(TestContext.Current.CancellationToken));
        Assert.Equal("Unauthorized", createError.RootElement.GetProperty("message").GetString());

        using var omittedUpdate = await host.Client.PutAsJsonAsync($"/accounts/{accountId}", new { dob = "01-01-2000" }, TestContext.Current.CancellationToken);
        Assert.Equal(HttpStatusCode.OK, omittedUpdate.StatusCode);
        using var omittedJson = JsonDocument.Parse(await omittedUpdate.Content.ReadAsStringAsync(TestContext.Current.CancellationToken));
        Assert.Equal(spouse, omittedJson.RootElement.GetProperty("spouseAccountId").GetString());

        using var rejectedAssignment = await host.Client.PutAsJsonAsync($"/accounts/{accountId}", new { dob = "01-01-2000", spouseAccountId = "another-id" }, TestContext.Current.CancellationToken);
        Assert.Equal(HttpStatusCode.Unauthorized, rejectedAssignment.StatusCode);
        using var assignmentError = JsonDocument.Parse(await rejectedAssignment.Content.ReadAsStringAsync(TestContext.Current.CancellationToken));
        Assert.Equal("Unauthorized", assignmentError.RootElement.GetProperty("message").GetString());

        using var rejectedClear = await host.Client.PutAsJsonAsync($"/accounts/{accountId}", new { dob = "01-01-2000", spouseAccountId = (string?)null }, TestContext.Current.CancellationToken);
        Assert.Equal(HttpStatusCode.Unauthorized, rejectedClear.StatusCode);
        using var clearError = JsonDocument.Parse(await rejectedClear.Content.ReadAsStringAsync(TestContext.Current.CancellationToken));
        Assert.Equal("Unauthorized", clearError.RootElement.GetProperty("message").GetString());
        using var unchanged = await host.Client.GetAsync($"/accounts/{accountId}", TestContext.Current.CancellationToken);
        using var unchangedJson = JsonDocument.Parse(await unchanged.Content.ReadAsStringAsync(TestContext.Current.CancellationToken));
        Assert.Equal(spouse, unchangedJson.RootElement.GetProperty("spouseAccountId").GetString());

        host.SetIdentity("test-admin");
        var retryAsAdmin = Payload("user-create-with-spouse", null, false);
        retryAsAdmin["spouseAccountId"] = spouse;
        using var allowedCreate = await host.Client.PostAsJsonAsync("/accounts", retryAsAdmin, TestContext.Current.CancellationToken);
        Assert.Equal(HttpStatusCode.OK, allowedCreate.StatusCode);


        using var get = await host.Client.GetAsync($"/accounts/{accountId}", TestContext.Current.CancellationToken);
        Assert.Equal(HttpStatusCode.OK, get.StatusCode);
        using var finalJson = JsonDocument.Parse(await get.Content.ReadAsStringAsync(TestContext.Current.CancellationToken));
        Assert.False(finalJson.RootElement.TryGetProperty("spouseAccountId", out _));
    }

    [Fact]
    public async Task DeletingSpouseClearsSurvivingReference()
    {
        await using var host = await TestHost.StartAsync();
        var target = await Create(host.Client, "spouse-target");
        var payload = Payload("spouse-holder", null, false);
        payload["spouseAccountId"] = target;
        using var create = await host.Client.PostAsJsonAsync("/accounts", payload, TestContext.Current.CancellationToken);
        Assert.Equal(HttpStatusCode.OK, create.StatusCode);
        using var created = JsonDocument.Parse(await create.Content.ReadAsStringAsync(TestContext.Current.CancellationToken));
        var spouse = created.RootElement.GetProperty("id").GetString();
        using var delete = await host.Client.DeleteAsync($"/accounts/{target}", TestContext.Current.CancellationToken);
        Assert.Equal(HttpStatusCode.OK, delete.StatusCode);
        using var get = await host.Client.GetAsync($"/accounts/{spouse}", TestContext.Current.CancellationToken);
        Assert.Equal(HttpStatusCode.OK, get.StatusCode);
        using var json = JsonDocument.Parse(await get.Content.ReadAsStringAsync(TestContext.Current.CancellationToken));
        Assert.False(json.RootElement.TryGetProperty("spouseAccountId", out _));
    }

    [Fact]
    public async Task CreationReportsValidationErrorsAndHidesUnexpectedFailures()
    {
        await using var host = await TestHost.StartAsync();
        await Create(host.Client, "duplicate");
        var cancellation = TestContext.Current.CancellationToken;

        using var duplicate = await host.Client.PostAsJsonAsync("/accounts", Payload("duplicate", null, false), cancellation);
        Assert.Equal(HttpStatusCode.BadRequest, duplicate.StatusCode);
        Assert.Contains("already uses this email and date of birth", await duplicate.Content.ReadAsStringAsync(cancellation));

        host.GuardInterceptor.FailNextCreate = true;
        using var failure = await host.Client.PostAsJsonAsync("/accounts", Payload("other", null, false), cancellation);
        Assert.Equal(HttpStatusCode.InternalServerError, failure.StatusCode);
        var body = await failure.Content.ReadAsStringAsync(cancellation);
        Assert.Contains("Unable to create the account", body);
        Assert.DoesNotContain("sensitive database failure", body);
        Assert.False(host.GuardInterceptor.FailNextCreate);
    }

    [Fact]
    public async Task UnrelatedForeignKeyFailureIsNotReportedAsChildAccountError()
    {
        await using var host = await TestHost.StartAsync();
        var account = await Create(host.Client, "referenced");
        host.AddUnrelatedReference(account);

        using var response = await host.Client.DeleteAsync($"/accounts/{account}", TestContext.Current.CancellationToken);
        Assert.Equal(HttpStatusCode.InternalServerError, response.StatusCode);
        Assert.DoesNotContain("Cannot delete an account with child accounts", await response.Content.ReadAsStringAsync(TestContext.Current.CancellationToken));
        using var get = await host.Client.GetAsync($"/accounts/{account}", TestContext.Current.CancellationToken);
        Assert.Equal(HttpStatusCode.OK, get.StatusCode);
    }

    private static async Task<string> Create(HttpClient client, string name, string? parent = null, bool includeParent = false)
    {
        using var response = await client.PostAsJsonAsync("/accounts", Payload(name, parent, includeParent));
        var body = await response.Content.ReadAsStringAsync();
        Assert.True(response.StatusCode == HttpStatusCode.OK, body);
        using var json = JsonDocument.Parse(body);
        if (parent == null)
            Assert.False(json.RootElement.TryGetProperty("parentAccountId", out _));
        else
            Assert.Equal(parent, json.RootElement.GetProperty("parentAccountId").GetString());
        return json.RootElement.GetProperty("id").GetString()!;
    }

    private static Dictionary<string, object?> Payload(string name, string? parent, bool includeParent)
    {
        var payload = new Dictionary<string, object?>
        {
            ["title"] = "Mx",
            ["firstName"] = name,
            ["lastName"] = "Example",
            ["role"] = "User",
            ["email"] = name + "@example.test",
            ["dob"] = "01-01-2000",
            ["password"] = "password",
            ["confirmPassword"] = "password"
        };
        if (includeParent)
            payload["parentAccountId"] = parent;
        return payload;
    }

    private sealed class GuardInterceptor : DbCommandInterceptor
    {
        public bool FailNextCreate { get; set; }

        public override InterceptionResult<DbDataReader> ReaderExecuting(DbCommand command,
            CommandEventData eventData, InterceptionResult<DbDataReader> result)
        {
            if (FailNextCreate && command.CommandText.Contains("SELECT EXISTS", StringComparison.OrdinalIgnoreCase) &&
                command.CommandText.Contains("Email", StringComparison.Ordinal))
            {
                FailNextCreate = false;
                throw new InvalidOperationException("sensitive database failure");
            }
            return result;
        }
    }

    private sealed class TestHost : IAsyncDisposable
    {
        private const string Secret = "test-jwt-secret-at-least-thirty-two-bytes";
        private readonly IHost _host;
        private readonly SqliteConnection _connection;
        public HttpClient Client { get; }
        public GuardInterceptor GuardInterceptor { get; }
        public string ContentRootPath => _host.Services.GetRequiredService<IWebHostEnvironment>().ContentRootPath;

        private TestHost(IHost host, SqliteConnection connection, HttpClient client, GuardInterceptor interceptor)
        {
            _host = host;
            _connection = connection;
            Client = client;
            GuardInterceptor = interceptor;
        }

        public static async Task<TestHost> StartAsync(string environment = "Production")
        {
            var connectionString = $"Data Source={Guid.NewGuid():N};Mode=Memory;Cache=Shared;Foreign Keys=True";
            var connection = new SqliteConnection(connectionString);
            await connection.OpenAsync();
            var interceptor = new GuardInterceptor();
            var host = new HostBuilder()
                .ConfigureAppConfiguration(config => config.AddInMemoryCollection(new Dictionary<string, string?>
                {
                    ["ConnectionStrings:WebApiDatabase"] = connectionString,
                    ["AppSettings:JwtSecret"] = Secret
                }))
                .ConfigureWebHost(web => web.UseKestrel().UseUrls("http://127.0.0.1:0")
                    .UseSetting(WebHostDefaults.ApplicationKey, typeof(Startup).Assembly.FullName)
                    .UseEnvironment(environment)
                    .UseStartup<Startup>()
                    .ConfigureServices(services => services.AddDbContext<DataContext>(options => options.AddInterceptors(interceptor))))
                .Build();
            try
            {
                await host.StartAsync();
                using (var scope = host.Services.CreateScope())
                {
                    var db = scope.ServiceProvider.GetRequiredService<DataContext>();
                    db.Accounts.Add(new Account { Id = "test-admin", UserName = "test-admin", Role = Role.Admin, Created = DateTime.UtcNow });
                    db.SaveChanges();
                }
                var address = host.Services.GetRequiredService<IServer>().Features.Get<IServerAddressesFeature>()!.Addresses;
                var client = new HttpClient { BaseAddress = new Uri(System.Linq.Enumerable.Single(address)) };
                var jwt = new JwtSecurityToken(claims: new[] { new Claim("id", "test-admin") },
                    expires: DateTime.UtcNow.AddMinutes(10),
                    signingCredentials: new SigningCredentials(new SymmetricSecurityKey(Encoding.ASCII.GetBytes(Secret)), SecurityAlgorithms.HmacSha256));
                client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", new JwtSecurityTokenHandler().WriteToken(jwt));
                return new TestHost(host, connection, client, interceptor);
            }
            catch
            {
                host.Dispose();
                await connection.DisposeAsync();
                throw;
            }
        }

        public bool HasAccount(string email)
        {
            using var scope = _host.Services.CreateScope();
            return scope.ServiceProvider.GetRequiredService<DataContext>().Accounts.Any(account => account.Email == email);
        }

        public bool PasswordMatches(string email, string password)
        {
            using var scope = _host.Services.CreateScope();
            var account = scope.ServiceProvider.GetRequiredService<DataContext>().Accounts.Single(item => item.Email == email);
            return BCrypt.Net.BCrypt.Verify(password, account.PasswordHash);
        }

        public int PeriodCount(string email)
        {
            using var scope = _host.Services.CreateScope();
            var db = scope.ServiceProvider.GetRequiredService<DataContext>();
            var id = db.Accounts.Single(account => account.Email == email).Id;
            return db.UnavailabilityPeriods.Count(period => period.AccountId == id);
        }

        public async Task<string> GenerateMfaCode(string id)
        {
            using var scope = _host.Services.CreateScope();
            return await scope.ServiceProvider.GetRequiredService<IMfaService>().GenerateMfaCodeAsync(id);
        }

        public void InvalidateUserName(string id)
        {
            using var scope = _host.Services.CreateScope();
            var db = scope.ServiceProvider.GetRequiredService<DataContext>();
            db.Accounts.Find(id)!.UserName = null!;
            db.SaveChanges();
        }

        public void SetEmail(string id, string? email)
        {
            using var scope = _host.Services.CreateScope();
            var db = scope.ServiceProvider.GetRequiredService<DataContext>();
            db.Accounts.Find(id)!.Email = email;
            db.SaveChanges();
        }

        public void AddUnrelatedReference(string id)
        {
            using var command = _connection.CreateCommand();
            command.CommandText = "CREATE TABLE OtherReference (AccountId TEXT REFERENCES AspNetUsers(Id)); INSERT INTO OtherReference VALUES ($id)";
            command.Parameters.AddWithValue("$id", id);
            command.ExecuteNonQuery();
        }

        public void SetAdmin(string id)
        {
            using var scope = _host.Services.CreateScope();
            var db = scope.ServiceProvider.GetRequiredService<DataContext>();
            var account = db.Accounts.Find(id)!;
            account.Role = Role.Admin;
            db.SaveChanges();
        }

        public void SetIdentity(string id)
        {
            var jwt = new JwtSecurityToken(claims: new[] { new Claim("id", id) },
                expires: DateTime.UtcNow.AddMinutes(10),
                signingCredentials: new SigningCredentials(new SymmetricSecurityKey(Encoding.ASCII.GetBytes(Secret)), SecurityAlgorithms.HmacSha256));
            Client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", new JwtSecurityTokenHandler().WriteToken(jwt));
        }

        public async ValueTask DisposeAsync()
        {
            Client.Dispose();
            await _host.StopAsync();
            _host.Dispose();
            await _connection.DisposeAsync();
        }
    }
}
