using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Threading.Tasks;
using Aspose.Cells;
using AutoMapper;
using Backend.Interfaces;
using Microsoft.AspNetCore.Identity;
using Microsoft.Data.Sqlite;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging.Abstractions;
using Microsoft.Extensions.Options;
using WebApi.Entities;
using WebApi.Helpers;
using WebApi.Models.Accounts;
using WebApi.Services;
using Xunit;

namespace Backend.Tests;

public class ChildAccountTests
{
    [Fact]
    public void CreatesRootsAndMultipleGenerationsAndPersistsParentIds()
    {
        using var fixture = new Fixture();
        var root = fixture.Service.Create(Request("root"));
        var child = fixture.Service.Create(Request("child", root.Id));
        var grandchild = fixture.Service.Create(Request("grandchild", child.Id));

        Assert.Null(root.ParentAccountId);
        Assert.Equal(root.Id, child.ParentAccountId);
        Assert.Equal(child.Id, grandchild.ParentAccountId);
        fixture.Context.ChangeTracker.Clear();
        Assert.Equal(root.Id, fixture.Service.GetById(child.Id).ParentAccountId);
        Assert.Equal(child.Id, fixture.Context.Accounts.Single(a => a.Id == grandchild.Id).ParentAccountId);
        Assert.Equal(root.Id, fixture.Service.GetAll().Single(a => a.Id == child.Id).ParentAccountId);
    }

    [Fact]
    public void ChildSharingParentEmailKeepsParentAfterSubsequentUpdate()
    {
        using var fixture = new Fixture();
        var parent = fixture.Service.Create(Request("parent"));
        var request = Request("child", parent.Id);
        request.Email = parent.Email;
        request.Dob = "02-01-2000";
        var child = fixture.Service.Create(request);
        fixture.Context.ChangeTracker.Clear();
        Assert.Equal(parent.Id, fixture.Context.Accounts.Single(account => account.Id == child.Id).ParentAccountId);

        var result = fixture.Service.Update(child.Id, new AccountRequest { Dob = request.Dob, FirstName = "Updated" });
        Assert.Equal(AccountUpdateStatus.Success, result.Status);
        fixture.Context.ChangeTracker.Clear();
        var saved = fixture.Context.Accounts.Single(account => account.Id == child.Id);
        Assert.Equal(parent.Id, saved.ParentAccountId);
        Assert.Equal(parent.Email, saved.Email);
        Assert.Equal("Updated", saved.FirstName);
    }

    [Fact]
    public void RegistrationDoesNotShareAnEmailWithoutAnEstablishedRelationship()
    {
        using var fixture = new Fixture();
        var first = new RegisterRequest { Title = "Mx", FirstName = "First", LastName = "Example", Email = "shared@example.test", Dob = "01-01-2000", Password = "password", ConfirmPassword = "password", AcceptTerms = true };
        Assert.True(fixture.Service.Register(first, "http://localhost:4200").Succeeded);
        var second = new RegisterRequest { Title = "Mx", FirstName = "Second", LastName = "Example", Email = "SHARED@example.test", Dob = "02-01-2000", Password = "password", ConfirmPassword = "password", AcceptTerms = true };

        Assert.True(fixture.Service.Register(second, "http://localhost:4200").Succeeded);
        fixture.Context.ChangeTracker.Clear();
        Assert.Single(fixture.Context.Accounts);
        Assert.Equal(2, fixture.Email.Messages.Count);
        Assert.Contains("Already Exists", fixture.Email.Messages[1]);
    }

    [Fact]
    public void ImportRejectsUnrelatedSharedEmailAndRollsBack()
    {
        using var fixture = new Fixture();
        var existing = fixture.Service.Create(Request("existing"));
        var path = Path.Combine(Path.GetTempPath(), $"scheduler-import-{Guid.NewGuid():N}.xlsx");
        try
        {
            var workbook = new Workbook();
            AddImportRow(workbook, 0, "first", "shared@example.test", 1);
            AddImportRow(workbook, 1, "second", "SHARED@example.test", 2);
            workbook.Save(path);

            var error = Assert.Throws<AppException>(() => fixture.Service.UploadUserAccounts(path));
            Assert.Contains("Row 2", error.Message);
            Assert.Contains("spouse or direct parent", error.Message);
            fixture.Context.ChangeTracker.Clear();
            Assert.Equal(existing.Id, Assert.Single(fixture.Context.Accounts).Id);
        }
        finally
        {
            File.Delete(path);
        }
    }

    [Fact]
    public void FailedImportRestoresAdminAndItsParent()
    {
        using var fixture = new Fixture();
        var parent = fixture.Service.Create(Request("parent"));
        var admin = fixture.Service.Create(Request("admin-child", parent.Id));
        fixture.Context.Accounts.Single(account => account.Id == admin.Id).Role = Role.Admin;
        fixture.Context.SaveChanges();
        var path = Path.Combine(Path.GetTempPath(), $"scheduler-import-{Guid.NewGuid():N}.xlsx");
        try
        {
            var workbook = new Workbook();
            var cells = workbook.Worksheets[0].Cells;
            cells[0, 3].PutValue("import@example.test");
            cells[0, 5].PutValue(new DateTime(2000, 1, 1));
            var dateStyle = workbook.CreateStyle();
            dateStyle.Number = 14;
            cells[0, 5].SetStyle(dateStyle);
            workbook.Save(path);
            Assert.Throws<AppException>(() => fixture.Service.UploadUserAccounts(path));
            fixture.Context.ChangeTracker.Clear();
            Assert.Equal(2, fixture.Context.Accounts.Count());
            var remaining = fixture.Context.Accounts.Single(account => account.Id == admin.Id);
            Assert.Equal(parent.Id, remaining.ParentAccountId);
        }
        finally
        {
            File.Delete(path);
        }
    }

    [Theory]
    [InlineData(false)]
    [InlineData(true)]
    public void ImportCreatesFamilyRelationshipsAndSharedEmails(bool withHeaders)
    {
        using var fixture = new Fixture();
        var path = Path.Combine(Path.GetTempPath(), $"scheduler-import-{Guid.NewGuid():N}.xlsx");
        try
        {
            var workbook = new Workbook();
            var offset = withHeaders ? 1 : 0;
            if (withHeaders) AddAccountHeaders(workbook);
            AddImportRow(workbook, offset, "parent", "family@example.test", 1);
            AddImportRow(workbook, offset + 1, "spouse", "family@example.test", 2, spouse: offset + 1);
            AddImportRow(workbook, offset + 2, "child", "family@example.test", 3, parent: offset + 1);
            AddImportRow(workbook, offset + 3, "sibling", "FAMILY@example.test", 4, parent: offset + 1);
            AddImportRow(workbook, offset + 4, "grandchild", "family@example.test", 5, parent: offset + 3);
            AddImportRow(workbook, offset + 5, "child", "family@example.test", 3, parent: offset + 1);
            workbook.Save(path);
            fixture.Service.UploadUserAccounts(path);
            fixture.Context.ChangeTracker.Clear();
            var accounts = fixture.Context.Accounts.Include(account => account.UserFunctions).ToList();
            Assert.Equal(5, accounts.Count);
            var parent = accounts.Single(account => account.FirstName == "parent");
            var spouse = accounts.Single(account => account.FirstName == "spouse");
            var child = accounts.Single(account => account.FirstName == "child");
            Assert.Equal(spouse.Id, parent.SpouseAccountId);
            Assert.Equal(parent.Id, spouse.SpouseAccountId);
            Assert.Equal(parent.Id, child.ParentAccountId);
            Assert.Equal(parent.Id, accounts.Single(account => account.FirstName == "sibling").ParentAccountId);
            Assert.Equal(child.Id, accounts.Single(account => account.FirstName == "grandchild").ParentAccountId);
            Assert.Equal(2, child.UserFunctions.Count);
        }
        finally { File.Delete(path); }
    }

    [Fact]
    public void AccountImportAcceptsCaseInsensitiveTrimmedHeaders()
    {
        using var fixture = new Fixture();
        var path = Path.Combine(Path.GetTempPath(), $"scheduler-import-{Guid.NewGuid():N}.xlsx");
        try
        {
            var workbook = new Workbook();
            AddAccountHeaders(workbook);
            for (var column = 0; column < 11; column++)
                workbook.Worksheets[0].Cells[0, column].PutValue(" " + workbook.Worksheets[0].Cells[0, column].StringValue.ToLowerInvariant() + " ");
            AddImportRow(workbook, 1, "person", "person@example.test", 1);
            workbook.Save(path);
            fixture.Service.UploadUserAccounts(path);
            fixture.Context.ChangeTracker.Clear();
            Assert.Equal("person", Assert.Single(fixture.Context.Accounts).FirstName);
        }
        finally { File.Delete(path); }
    }

    [Theory]
    [InlineData("invalid-header", "header in column 2")]
    [InlineData("formula-header", "header in column 2")]
    [InlineData("header-only", "spreadsheet is empty")]
    [InlineData("header-parent", "parent must reference an earlier")]
    [InlineData("header-spouse", "spouse must reference an earlier")]
    [InlineData("header-period", "does not refer to an account row")]
    public void AccountImportRejectsInvalidHeadersOrHeaderReferencesAndRollsBack(string scenario, string message)
    {
        using var fixture = new Fixture();
        var existing = fixture.Service.Create(Request("existing"));
        var path = Path.Combine(Path.GetTempPath(), $"scheduler-import-{Guid.NewGuid():N}.xlsx");
        try
        {
            var workbook = new Workbook();
            AddAccountHeaders(workbook);
            if (scenario != "header-only") AddImportRow(workbook, 1, "person", "person@example.test", 1);
            if (scenario == "invalid-header") workbook.Worksheets[0].Cells[0, 1].PutValue("Wrong");
            if (scenario == "formula-header") workbook.Worksheets[0].Cells[0, 1].Formula = "=\"First Name\"";
            if (scenario == "header-parent") workbook.Worksheets[0].Cells[1, 9].PutValue(1);
            if (scenario == "header-spouse") workbook.Worksheets[0].Cells[1, 10].PutValue(1);
            if (scenario == "header-period")
            {
                var sheet = workbook.Worksheets.Add("Unavailability");
                sheet.Cells[0, 0].PutValue("User Row");
                sheet.Cells[0, 1].PutValue("Start");
                sheet.Cells[0, 2].PutValue("End");
                sheet.Cells[1, 0].PutValue(1);
                sheet.Cells[1, 1].PutValue("2026-10-01T08:00");
                sheet.Cells[1, 2].PutValue("2026-10-01T09:00");
            }
            workbook.Save(path);
            var error = Assert.Throws<AppException>(() => fixture.Service.UploadUserAccounts(path));
            Assert.Contains(message, error.Message);
            fixture.Context.ChangeTracker.Clear();
            Assert.Equal(existing.Id, Assert.Single(fixture.Context.Accounts).Id);
        }
        finally { File.Delete(path); }
    }

    [Fact]
    public void AccountImportAllowsBlankTasksWithRelationshipsAndRepeatedRows()
    {
        using var fixture = new Fixture();
        var path = Path.Combine(Path.GetTempPath(), $"scheduler-import-{Guid.NewGuid():N}.xlsx");
        try
        {
            var workbook = new Workbook();
            AddImportRow(workbook, 0, "parent", "family@example.test", 1);
            workbook.Worksheets[0].Cells[0, 7].PutValue(" ");
            AddImportRow(workbook, 1, "child", "family@example.test", 2, parent: 1);
            workbook.Worksheets[0].Cells[1, 7].PutValue(" ");
            AddImportRow(workbook, 2, "child", "family@example.test", 2, parent: 1);
            workbook.Save(path);
            fixture.Service.UploadUserAccounts(path);
            fixture.Context.ChangeTracker.Clear();
            var accounts = fixture.Context.Accounts.Include(account => account.UserFunctions).ToList();
            Assert.Equal(2, accounts.Count);
            var parent = accounts.Single(account => account.FirstName == "parent");
            var child = accounts.Single(account => account.FirstName == "child");
            Assert.Empty(parent.UserFunctions);
            Assert.Equal(parent.Id, child.ParentAccountId);
            Assert.Equal("Acolyte", Assert.Single(child.UserFunctions).UserFunction);
        }
        finally { File.Delete(path); }
    }

    [Fact]
    public void AccountImportAllowsWorkbookWithNoTaskColumn()
    {
        using var fixture = new Fixture();
        var path = Path.Combine(Path.GetTempPath(), $"scheduler-import-{Guid.NewGuid():N}.xlsx");
        try
        {
            var workbook = new Workbook();
            AddImportRow(workbook, 0, "person", "person@example.test", 1);
            workbook.Worksheets[0].Cells[0, 7].PutValue(string.Empty);
            workbook.Save(path);
            fixture.Service.UploadUserAccounts(path);
            fixture.Context.ChangeTracker.Clear();
            var account = Assert.Single(fixture.Context.Accounts.Include(item => item.UserFunctions));
            Assert.Empty(account.UserFunctions);
        }
        finally { File.Delete(path); }
    }

    [Theory]
    [InlineData(true)]
    [InlineData(false)]
    public void AccountImportRejectsGroupWithoutTaskAndUnknownTasks(bool groupWithoutTask)
    {
        using var fixture = new Fixture();
        var existing = fixture.Service.Create(Request("existing"));
        var path = Path.Combine(Path.GetTempPath(), $"scheduler-import-{Guid.NewGuid():N}.xlsx");
        try
        {
            var workbook = new Workbook();
            AddImportRow(workbook, 0, "imported", "imported@example.test", 1);
            workbook.Worksheets[0].Cells[0, 7].PutValue(groupWithoutTask ? " " : "UnknownTask");
            if (groupWithoutTask) workbook.Worksheets[0].Cells[0, 8].PutValue("A");
            workbook.Save(path);
            var error = Assert.Throws<AppException>(() => fixture.Service.UploadUserAccounts(path));
            Assert.Contains(groupWithoutTask ? "group requires a task" : "UnknownTask", error.Message);
            fixture.Context.ChangeTracker.Clear();
            Assert.Equal(existing.Id, Assert.Single(fixture.Context.Accounts).Id);
        }
        finally { File.Delete(path); }
    }

    [Theory]
    [InlineData(false)]
    [InlineData(true)]
    public void AccountImportRestoresUnavailabilityUsingUsersWorksheetRows(bool withHeaders)
    {
        using var fixture = new Fixture();
        var path = Path.Combine(Path.GetTempPath(), $"scheduler-import-{Guid.NewGuid():N}.xlsx");
        try
        {
            var workbook = new Workbook();
            var offset = withHeaders ? 1 : 0;
            if (withHeaders) AddAccountHeaders(workbook);
            AddImportRow(workbook, offset, "first", "first@example.test", 1);
            AddImportRow(workbook, offset + 1, "second", "second@example.test", 2);
            var unavailability = workbook.Worksheets.Add("Unavailability");
            unavailability.Cells[0, 0].PutValue("User Row");
            unavailability.Cells[0, 1].PutValue("Start");
            unavailability.Cells[0, 2].PutValue("End");
            unavailability.Cells[1, 0].PutValue(offset + 2);
            unavailability.Cells[1, 1].PutValue("2026-10-03T09:00");
            unavailability.Cells[1, 2].PutValue("2026-10-03T11:00");
            unavailability.Cells[2, 0].PutValue(offset + 1);
            unavailability.Cells[2, 1].PutValue("2026-10-01T08:00");
            unavailability.Cells[2, 2].PutValue("2026-10-01T10:00");
            workbook.Save(path);

            fixture.Service.UploadUserAccounts(path);
            fixture.Context.ChangeTracker.Clear();
            var first = fixture.Context.Accounts.Single(account => account.FirstName == "first");
            var second = fixture.Context.Accounts.Single(account => account.FirstName == "second");
            var periods = fixture.Context.UnavailabilityPeriods.OrderBy(period => period.Start).ToArray();
            Assert.Equal(2, periods.Length);
            Assert.Equal(first.Id, periods[0].AccountId);
            Assert.Equal("2026-10-01T08:00", periods[0].Start);
            Assert.Equal(second.Id, periods[1].AccountId);
            Assert.Equal("2026-10-03T09:00", periods[1].Start);
        }
        finally { File.Delete(path); }
    }

    [Fact]
    public void AccountImportRejectsInvalidUnavailabilityUserRowAndRollsBack()
    {
        using var fixture = new Fixture();
        var existing = fixture.Service.Create(Request("existing"));
        var path = Path.Combine(Path.GetTempPath(), $"scheduler-import-{Guid.NewGuid():N}.xlsx");
        try
        {
            var workbook = new Workbook();
            AddImportRow(workbook, 0, "imported", "imported@example.test", 1);
            var unavailability = workbook.Worksheets.Add("Unavailability");
            unavailability.Cells[0, 0].PutValue("User Row");
            unavailability.Cells[0, 1].PutValue("Start");
            unavailability.Cells[0, 2].PutValue("End");
            unavailability.Cells[1, 0].PutValue(2);
            unavailability.Cells[1, 1].PutValue("2026-10-03T09:00");
            unavailability.Cells[1, 2].PutValue("2026-10-03T11:00");
            workbook.Save(path);

            var error = Assert.Throws<AppException>(() => fixture.Service.UploadUserAccounts(path));
            Assert.Contains("does not refer to an account row", error.Message);
            fixture.Context.ChangeTracker.Clear();
            Assert.Equal(existing.Id, Assert.Single(fixture.Context.Accounts).Id);
        }
        finally { File.Delete(path); }
    }

    [Fact]
    public void AccountImportSkipsEmptyRowsAndUsesActualSpreadsheetRowNumbers()
    {
        using var fixture = new Fixture();
        var path = Path.Combine(Path.GetTempPath(), $"scheduler-import-{Guid.NewGuid():N}.xlsx");
        try
        {
            var workbook = new Workbook();
            var cells = workbook.Worksheets[0].Cells;
            cells[0, 0].PutValue(" ");
            AddImportRow(workbook, 1, "parent", "family@example.test", 1);
            cells[2, 3].PutValue("  ");
            AddImportRow(workbook, 3, "child", "family@example.test", 2, parent: 2);
            cells[4, 0].PutValue(" ");
            workbook.Save(path);
            fixture.Service.UploadUserAccounts(path);
            fixture.Context.ChangeTracker.Clear();
            var accounts = fixture.Context.Accounts.ToList();
            Assert.Equal(2, accounts.Count);
            Assert.Equal(accounts.Single(item => item.FirstName == "parent").Id,
                accounts.Single(item => item.FirstName == "child").ParentAccountId);
        }
        finally { File.Delete(path); }
    }

    [Theory]
    [InlineData(false)]
    [InlineData(true)]
    public void AccountImportRejectsBlankOnlyOrPartiallyFilledRowsAndPreservesExistingAccounts(bool partial)
    {
        using var fixture = new Fixture();
        var existing = fixture.Service.Create(Request("existing"));
        var path = Path.Combine(Path.GetTempPath(), $"scheduler-import-{Guid.NewGuid():N}.xlsx");
        try
        {
            var workbook = new Workbook();
            workbook.Worksheets[0].Cells[2, 3].PutValue(partial ? "partial@example.test" : " ");
            workbook.Save(path);
            var error = Assert.Throws<AppException>(() => fixture.Service.UploadUserAccounts(path));
            Assert.Contains(partial ? "row 3" : "spreadsheet is empty", error.Message);
            fixture.Context.ChangeTracker.Clear();
            Assert.Equal(existing.Id, Assert.Single(fixture.Context.Accounts).Id);
        }
        finally { File.Delete(path); }
    }

    [Fact]
    public void AccountImportRejectsReferenceToSkippedBlankRow()
    {
        using var fixture = new Fixture();
        var existing = fixture.Service.Create(Request("existing"));
        var path = Path.Combine(Path.GetTempPath(), $"scheduler-import-{Guid.NewGuid():N}.xlsx");
        try
        {
            var workbook = new Workbook();
            AddImportRow(workbook, 0, "parent", "family@example.test", 1);
            AddImportRow(workbook, 2, "child", "family@example.test", 2, parent: 2);
            workbook.Save(path);
            var error = Assert.Throws<AppException>(() => fixture.Service.UploadUserAccounts(path));
            Assert.Contains("Row 3", error.Message);
            Assert.Contains("earlier spreadsheet row number", error.Message);
            fixture.Context.ChangeTracker.Clear();
            Assert.Equal(existing.Id, Assert.Single(fixture.Context.Accounts).Id);
        }
        finally { File.Delete(path); }
    }

    [Theory]
    [InlineData("2", "parent")]
    [InlineData("abc", "parent")]
    [InlineData("9", "parent")]
    public void ImportRejectsInvalidOrForwardFamilyRowReferences(string reference, string relation)
    {
        using var fixture = new Fixture();
        var existing = fixture.Service.Create(Request("existing"));
        var path = Path.Combine(Path.GetTempPath(), $"scheduler-import-{Guid.NewGuid():N}.xlsx");
        try
        {
            var workbook = new Workbook();
            AddImportRow(workbook, 0, "first", "first@example.test", 1);
            workbook.Worksheets[0].Cells[0, 9].PutValue(reference);
            workbook.Save(path);
            var error = Assert.Throws<AppException>(() => fixture.Service.UploadUserAccounts(path));
            Assert.Contains($"{relation} must reference an earlier", error.Message);
            fixture.Context.ChangeTracker.Clear();
            Assert.Equal(existing.Id, Assert.Single(fixture.Context.Accounts).Id);
        }
        finally { File.Delete(path); }
    }

    [Fact]
    public void ImportRejectsDifferentPeopleWithSameEmailAndDateOfBirth()
    {
        using var fixture = new Fixture();
        var existing = fixture.Service.Create(Request("existing"));
        var path = Path.Combine(Path.GetTempPath(), $"scheduler-import-{Guid.NewGuid():N}.xlsx");
        try
        {
            var workbook = new Workbook();
            AddImportRow(workbook, 0, "parent", "family@example.test", 1);
            AddImportRow(workbook, 1, "child", "FAMILY@example.test", 1, parent: 1);
            workbook.Save(path);
            var error = Assert.Throws<AppException>(() => fixture.Service.UploadUserAccounts(path));
            Assert.Contains("email and date of birth", error.Message);
            fixture.Context.ChangeTracker.Clear();
            Assert.Equal(existing.Id, Assert.Single(fixture.Context.Accounts).Id);
        }
        finally { File.Delete(path); }
    }

    [Theory]
    [InlineData(false)]
    [InlineData(true)]
    public void ImportSkipsAdministratorDataButPreservesReferencesAndPeriods(bool withHeaders)
    {
        using var fixture = new Fixture();
        var admin = fixture.Service.Create(Request("admin"));
        var existingAdmin = fixture.Context.Accounts.Include(account => account.UserFunctions).Single(account => account.Id == admin.Id);
        existingAdmin.Role = Role.Admin;
        existingAdmin.UserFunctions.Add(new AgentTask { UserFunction = "Original", Group = "", PreferredTime = "00:00" });
        fixture.Context.UnavailabilityPeriods.Add(new UnavailabilityPeriod { AccountId = admin.Id, Start = "2026-01-01T08:00", End = "2026-01-01T09:00" });
        fixture.Context.SaveChanges();
        var path = Path.Combine(Path.GetTempPath(), $"scheduler-import-{Guid.NewGuid():N}.xlsx");
        try
        {
            var workbook = new Workbook();
            var offset = withHeaders ? 1 : 0;
            if (withHeaders) AddAccountHeaders(workbook);
            AddImportRow(workbook, offset, "admin", "ADMIN@example.test", 1);
            workbook.Worksheets[0].Cells[offset, 6].PutValue("");
            workbook.Worksheets[0].Cells[offset, 7].PutValue("InvalidTask");
            AddImportRow(workbook, offset + 1, "child", "admin@example.test", 2, parent: offset + 1);
            var sheet = workbook.Worksheets.Add("Unavailability");
            sheet.Cells[0, 0].PutValue("User Row");
            sheet.Cells[0, 1].PutValue("Start");
            sheet.Cells[0, 2].PutValue("End");
            sheet.Cells[1, 0].PutValue(offset + 1);
            sheet.Cells[1, 1].PutValue("ignored");
            sheet.Cells[2, 0].PutValue(offset + 2);
            sheet.Cells[2, 1].PutValue("2026-10-01T08:00");
            sheet.Cells[2, 2].PutValue("2026-10-01T10:00");
            workbook.Save(path);

            fixture.Service.UploadUserAccounts(path);
            fixture.Context.ChangeTracker.Clear();
            var savedAdmin = fixture.Context.Accounts.Include(account => account.UserFunctions).Single(account => account.Id == admin.Id);
            Assert.Equal("Original", Assert.Single(savedAdmin.UserFunctions).UserFunction);
            Assert.True(BCrypt.Net.BCrypt.Verify("password", savedAdmin.PasswordHash));
            var child = fixture.Context.Accounts.Single(account => account.FirstName == "child");
            Assert.Equal(admin.Id, child.ParentAccountId);
            Assert.Equal("2026-01-01T08:00", Assert.Single(fixture.Context.UnavailabilityPeriods.Where(period => period.AccountId == admin.Id)).Start);
            Assert.Equal("2026-10-01T08:00", Assert.Single(fixture.Context.UnavailabilityPeriods.Where(period => period.AccountId == child.Id)).Start);
        }
        finally { File.Delete(path); }
    }

    [Fact]
    public void AdministratorOnlyImportDoesNotDeleteExistingUsers()
    {
        using var fixture = new Fixture();
        var admin = fixture.Service.Create(Request("admin"));
        fixture.Context.Accounts.Single(account => account.Id == admin.Id).Role = Role.Admin;
        fixture.Context.SaveChanges();
        var user = fixture.Service.Create(Request("existing"));
        var path = Path.Combine(Path.GetTempPath(), $"scheduler-import-{Guid.NewGuid():N}.xlsx");
        try
        {
            var workbook = new Workbook();
            AddImportRow(workbook, 0, "admin", "admin@example.test", 1);
            workbook.Worksheets[0].Cells[0, 6].PutValue("");
            workbook.Save(path);
            var error = Assert.Throws<AppException>(() => fixture.Service.UploadUserAccounts(path));
            Assert.Contains("no non-administrator accounts", error.Message);
            fixture.Context.ChangeTracker.Clear();
            Assert.Equal(2, fixture.Context.Accounts.Count());
            Assert.Contains(fixture.Context.Accounts, account => account.Id == user.Id);
        }
        finally { File.Delete(path); }
    }

    [Fact]
    public void ImportCanReferenceRetainedAdminAndDetachesOldParent()
    {
        using var fixture = new Fixture();
        var oldParent = fixture.Service.Create(Request("old-parent"));
        var admin = fixture.Service.Create(Request("admin", oldParent.Id));
        fixture.Context.Accounts.Single(account => account.Id == admin.Id).Role = Role.Admin;
        fixture.Context.SaveChanges();
        var path = Path.Combine(Path.GetTempPath(), $"scheduler-import-{Guid.NewGuid():N}.xlsx");
        try
        {
            var workbook = new Workbook();
            AddImportRow(workbook, 0, "admin", "admin@example.test", 1);
            AddImportRow(workbook, 1, "child", "admin@example.test", 2, parent: 1);
            workbook.Save(path);
            fixture.Service.UploadUserAccounts(path);
            fixture.Context.ChangeTracker.Clear();
            var accounts = fixture.Context.Accounts.ToList();
            Assert.Equal(2, accounts.Count);
            Assert.Null(accounts.Single(account => account.Id == admin.Id).ParentAccountId);
            Assert.Equal(admin.Id, accounts.Single(account => account.FirstName == "child").ParentAccountId);
        }
        finally { File.Delete(path); }
    }

    [Fact]
    public void ImportRejectsConflictingSpouseLinksWithoutDeletingExistingAccounts()
    {
        using var fixture = new Fixture();
        var existing = fixture.Service.Create(Request("existing"));
        var path = Path.Combine(Path.GetTempPath(), $"scheduler-import-{Guid.NewGuid():N}.xlsx");
        try
        {
            var workbook = new Workbook();
            AddImportRow(workbook, 0, "parent", "family@example.test", 1);
            AddImportRow(workbook, 1, "spouse", "family@example.test", 2, spouse: 1);
            AddImportRow(workbook, 2, "other", "family@example.test", 3, spouse: 1);
            workbook.Save(path);
            var error = Assert.Throws<AppException>(() => fixture.Service.UploadUserAccounts(path));
            Assert.Contains("spouse already has a spouse", error.Message);
            fixture.Context.ChangeTracker.Clear();
            Assert.Equal(existing.Id, Assert.Single(fixture.Context.Accounts).Id);
        }
        finally { File.Delete(path); }
    }

    [Theory]
    [InlineData(9)]
    [InlineData(10)]
    public void AccountImportRejectsInconsistentRelationshipReferencesAcrossRepeatedRows(int column)
    {
        using var fixture = new Fixture();
        var existing = fixture.Service.Create(Request("existing"));
        var path = Path.Combine(Path.GetTempPath(), $"scheduler-import-{Guid.NewGuid():N}.xlsx");
        try
        {
            var workbook = new Workbook();
            AddImportRow(workbook, 0, "related", "family@example.test", 1);
            AddImportRow(workbook, 1, "repeated", "family@example.test", 2, parent: column == 9 ? 1 : null,
                spouse: column == 10 ? 1 : null);
            AddImportRow(workbook, 2, "repeated", "family@example.test", 2);
            workbook.Save(path);

            var error = Assert.Throws<AppException>(() => fixture.Service.UploadUserAccounts(path));
            Assert.Contains($"{(column == 9 ? "Parent" : "Spouse")} reference must be consistent", error.Message);
            fixture.Context.ChangeTracker.Clear();
            Assert.Equal(existing.Id, Assert.Single(fixture.Context.Accounts).Id);
        }
        finally { File.Delete(path); }
    }

    [Theory]
    [InlineData(true, "DOB")]
    [InlineData(false, "Password")]
    public void AccountImportRequiresDateOfBirthAndPasswordWhenTrailingColumnsAreEmpty(bool omitDateOfBirth, string expectedError)
    {
        using var fixture = new Fixture();
        var existing = fixture.Service.Create(Request("existing"));
        var path = Path.Combine(Path.GetTempPath(), $"scheduler-import-{Guid.NewGuid():N}.xlsx");
        try
        {
            var workbook = new Workbook();
            var cells = workbook.Worksheets[0].Cells;
            cells[0, 0].PutValue("Mx");
            cells[0, 1].PutValue("partial");
            cells[0, 2].PutValue("Example");
            cells[0, 3].PutValue("partial@example.test");
            if (!omitDateOfBirth)
            {
                cells[0, 5].PutValue(new DateTime(2000, 1, 1));
                var style = workbook.CreateStyle();
                style.Number = 14;
                cells[0, 5].SetStyle(style);
            }
            if (omitDateOfBirth) cells[0, 6].PutValue("password");
            workbook.Save(path);

            var error = Assert.Throws<AppException>(() => fixture.Service.UploadUserAccounts(path));
            Assert.Contains(expectedError, error.Message);
            fixture.Context.ChangeTracker.Clear();
            Assert.Equal(existing.Id, Assert.Single(fixture.Context.Accounts).Id);
        }
        finally { File.Delete(path); }
    }

    [Theory]
    [InlineData(2026, 156)]
    [InlineData(2028, 159)]
    [InlineData(2022, 157)]
    [InlineData(2023, 158)]
    public void WeekendGenerationCreatesConfiguredTimesAndPreservesExistingSlots(int year, int expectedCount)
    {
        using var fixture = new Fixture();
        var first = Enumerable.Range(0, DateTime.IsLeapYear(year) ? 366 : 365)
            .Select(day => new DateTime(year, 1, 1).AddDays(day))
            .First(date => date.DayOfWeek == DayOfWeek.Saturday).AddHours(6);
        var firstDate = first.ToString("dd-MM-yyyy HH:mm", System.Globalization.CultureInfo.InvariantCulture);
        var previousMidnight = first.Date.ToString("dd-MM-yyyy HH:mm", System.Globalization.CultureInfo.InvariantCulture);
        fixture.Context.TimeSlotsTasks.Add(new TimeSlotTasks { Date = firstDate, Tasks = "Reader" });
        fixture.Context.TimeSlotsTasks.Add(new TimeSlotTasks { Date = previousMidnight, Tasks = "Legacy" });
        fixture.Context.TimeSlotsTasks.Add(new TimeSlotTasks { Date = "01-01-2020 10:00", Tasks = "Other" });
        fixture.Context.SaveChanges();

        fixture.Service.GenerateWeekendTimeSlots(year);
        fixture.Service.GenerateWeekendTimeSlots(year);
        fixture.Context.ChangeTracker.Clear();
        var slots = fixture.Context.TimeSlotsTasks.ToArray();
        var expectedDates = Enumerable.Range(0, DateTime.IsLeapYear(year) ? 366 : 365)
            .Select(day => new DateTime(year, 1, 1).AddDays(day))
            .SelectMany(date => date.DayOfWeek switch
            {
                DayOfWeek.Saturday => new[] { date.AddHours(6) },
                DayOfWeek.Sunday => new[] { date.AddHours(8).AddMinutes(30), date.AddHours(10) },
                _ => Array.Empty<DateTime>()
            })
            .Select(date => date.ToString("dd-MM-yyyy HH:mm", System.Globalization.CultureInfo.InvariantCulture))
            .OrderBy(date => date).ToArray();
        var generated = slots.Where(slot => slot.Date.Contains($"-{year} ") && slot.Date != previousMidnight).ToArray();
        Assert.Equal(expectedCount, generated.Length);
        Assert.Equal(expectedDates, generated.Select(slot => slot.Date).OrderBy(date => date).ToArray());
        Assert.Equal("Reader", Assert.Single(generated, slot => slot.Date == firstDate).Tasks);
        Assert.All(generated.Where(slot => slot.Date != firstDate), slot => Assert.Equal(string.Empty, slot.Tasks));
        Assert.Contains(slots, slot => slot.Date == previousMidnight && slot.Tasks == "Legacy");
        Assert.Contains(slots, slot => slot.Date == "01-01-2020 10:00" && slot.Tasks == "Other");
    }

    [Theory]
    [InlineData(1)]
    [InlineData(9999)]
    public void WeekendGenerationSupportsCalendarYearBoundaries(int year)
    {
        using var fixture = new Fixture();
        var slots = fixture.Service.GenerateWeekendTimeSlots(year);
        Assert.NotEmpty(slots);
        Assert.All(slots, slot => Assert.Equal(year, DateTime.ParseExact(slot.Date, "dd-MM-yyyy HH:mm", System.Globalization.CultureInfo.InvariantCulture).Year));
    }

    [Fact]
    public void WeekendGenerationUsesConfiguredTimesAndAllowsOneDay()
    {
        using var fixture = new Fixture(weekendRules: new Dictionary<string, string?> { ["WeekendTimeSlots:Sunday:0"] = "14:15" });
        var slots = fixture.Service.GenerateWeekendTimeSlots(2026);
        Assert.Equal(52, slots.Length);
        Assert.All(slots, slot => Assert.EndsWith(" 14:15", slot.Date));
        Assert.Contains(slots, slot => slot.Date == "04-01-2026 14:15");
    }

    [Fact]
    public void WeekendGenerationAppliesDefaultsPerDayAndTimeOnlyToNewSlots()
    {
        using var fixture = new Fixture(weekendRules: new Dictionary<string, string?>
        {
            ["WeekendTimeSlots:Saturday:0"] = "06:00",
            ["WeekendTimeSlots:Sunday:0"] = "06:00",
            ["WeekendTimeSlots:Sunday:1"] = "10:00",
            ["WeekendDefaultTasks:Saturday:0:Time"] = "06:00",
            ["WeekendDefaultTasks:Saturday:0:Tasks:0"] = "DefaultReader",
            ["WeekendDefaultTasks:Saturday:0:Tasks:1"] = "DefaultReader",
            ["WeekendDefaultTasks:Sunday:0:Time"] = "06:00",
            ["WeekendDefaultTasks:Sunday:0:Tasks:0"] = "DefaultChoir"
        });
        fixture.Context.AgentTaskConfigs.AddRange(
            new AgentTaskConfig { AgentTaskStr = "DefaultReader" },
            new AgentTaskConfig { AgentTaskStr = "DefaultChoir", IsGroup = true });
        fixture.Context.TimeSlotsTasks.Add(new TimeSlotTasks { Date = "03-01-2026 06:00", Tasks = "Existing" });
        fixture.Context.SaveChanges();

        fixture.Service.GenerateWeekendTimeSlots(2026);
        fixture.Service.GenerateWeekendTimeSlots(2026);
        fixture.Context.ChangeTracker.Clear();
        var slots = fixture.Context.TimeSlotsTasks.ToArray();
        Assert.Equal("Existing", Assert.Single(slots, slot => slot.Date == "03-01-2026 06:00").Tasks);
        Assert.Equal("DefaultReader DefaultReader", Assert.Single(slots, slot => slot.Date == "10-01-2026 06:00").Tasks);
        Assert.Equal("DefaultChoir", Assert.Single(slots, slot => slot.Date == "04-01-2026 06:00").Tasks);
        Assert.Equal(string.Empty, Assert.Single(slots, slot => slot.Date == "04-01-2026 10:00").Tasks);
    }

    [Fact]
    public void WeekendGenerationAcceptsEmptyDefaultTaskArraysFromJson()
    {
        const string json = "{\"WeekendTimeSlots\":{\"Saturday\":[\"06:00\"]},\"WeekendDefaultTasks\":{\"Saturday\":[{\"Time\":\"06:00\",\"Tasks\":[]}]}}";
        using var stream = new MemoryStream(System.Text.Encoding.UTF8.GetBytes(json));
        var configuration = new ConfigurationBuilder().AddJsonStream(stream).Build();
        var rules = configuration.AsEnumerable().ToDictionary(item => item.Key, item => item.Value);
        using var fixture = new Fixture(weekendRules: rules);

        var slots = fixture.Service.GenerateWeekendTimeSlots(2026);
        Assert.NotEmpty(slots);
        Assert.All(slots, slot => Assert.Equal(string.Empty, slot.Tasks));
    }

    [Theory]
    [InlineData("WeekendDefaultTasks:Monday:0:Time", "06:00")]
    [InlineData("WeekendDefaultTasks:Saturday:0:Time", "07:00")]
    [InlineData("WeekendDefaultTasks:Saturday:0:Tasks:0", "Unknown")]
    [InlineData("WeekendDefaultTasks:Saturday:0:Tasks", "Reader")]
    [InlineData("WeekendDefaultTasks:Saturday:0:Other", "value")]
    public void WeekendGenerationRejectsInvalidDefaultsWithoutChangingSlots(string key, string value)
    {
        var rules = new Dictionary<string, string?>
        {
            ["WeekendTimeSlots:Saturday:0"] = "06:00",
            ["WeekendDefaultTasks:Saturday:0:Time"] = "06:00"
        };
        rules[key] = value;
        using var fixture = new Fixture(weekendRules: rules);
        fixture.Context.TimeSlotsTasks.Add(new TimeSlotTasks { Date = "01-01-2020 10:00", Tasks = "Existing" });
        fixture.Context.SaveChanges();
        Assert.Throws<InvalidOperationException>(() => fixture.Service.GenerateWeekendTimeSlots(2026));
        fixture.Context.ChangeTracker.Clear();
        Assert.Equal("Existing", Assert.Single(fixture.Context.TimeSlotsTasks).Tasks);
    }

    [Fact]
    public void WeekendGenerationRejectsDuplicateDefaultTimes()
    {
        using var fixture = new Fixture(weekendRules: new Dictionary<string, string?>
        {
            ["WeekendTimeSlots:Saturday:0"] = "06:00",
            ["WeekendDefaultTasks:Saturday:0:Time"] = "06:00",
            ["WeekendDefaultTasks:Saturday:1:Time"] = "06:00"
        });
        Assert.Throws<InvalidOperationException>(() => fixture.Service.GenerateWeekendTimeSlots(2026));
        Assert.Empty(fixture.Context.TimeSlotsTasks);
    }

    [Theory]
    [InlineData("WeekendTimeSlots:Monday:0", "06:00")]
    [InlineData("WeekendTimeSlots:Saturday:0", "24:00")]
    [InlineData("WeekendTimeSlots:Saturday", "06:00")]
    public void WeekendGenerationRejectsInvalidConfigurationWithoutChangingSlots(string key, string value)
    {
        using var fixture = new Fixture(weekendRules: new Dictionary<string, string?> { [key] = value });
        fixture.Context.TimeSlotsTasks.Add(new TimeSlotTasks { Date = "01-01-2020 10:00", Tasks = "Reader" });
        fixture.Context.SaveChanges();
        Assert.Throws<InvalidOperationException>(() => fixture.Service.GenerateWeekendTimeSlots(2026));
        fixture.Context.ChangeTracker.Clear();
        Assert.Equal("01-01-2020 10:00", Assert.Single(fixture.Context.TimeSlotsTasks).Date);
    }

    [Fact]
    public void WeekendGenerationRejectsMissingOrDuplicateRules()
    {
        using var missing = new Fixture(weekendRules: new Dictionary<string, string?>());
        Assert.Throws<InvalidOperationException>(() => missing.Service.GenerateWeekendTimeSlots(2026));
        using var duplicate = new Fixture(weekendRules: new Dictionary<string, string?>
        {
            ["WeekendTimeSlots:Saturday:0"] = "06:00",
            ["WeekendTimeSlots:Saturday:1"] = "06:00"
        });
        Assert.Throws<InvalidOperationException>(() => duplicate.Service.GenerateWeekendTimeSlots(2026));
        Assert.Empty(duplicate.Context.TimeSlotsTasks);
    }

    [Fact]
    public void WeekendGenerationRollsBackOnFailure()
    {
        using var fixture = new Fixture();
        fixture.Context.TimeSlotsTasks.Add(new TimeSlotTasks { Date = "01-01-2020 10:00", Tasks = "Reader" });
        fixture.Context.SaveChanges();
        fixture.Context.Database.ExecuteSqlRaw("CREATE TRIGGER FailWeekend BEFORE INSERT ON TimeSlotsTasks WHEN NEW.Date = '11-01-2026 08:30' BEGIN SELECT RAISE(FAIL, 'test failure'); END;");
        Assert.ThrowsAny<Exception>(() => fixture.Service.GenerateWeekendTimeSlots(2026));
        fixture.Context.ChangeTracker.Clear();
        Assert.Equal("01-01-2020 10:00", Assert.Single(fixture.Context.TimeSlotsTasks).Date);
    }

    [Fact]
    public void DeleteAllTimeSlotsRemovesEverySlotAndPreservesOtherData()
    {
        using var fixture = new Fixture();
        var account = fixture.Service.Create(Request("existing"));
        fixture.Context.AgentTaskConfigs.Add(new AgentTaskConfig { AgentTaskStr = "Reader" });
        fixture.Context.TimeSlotsTasks.AddRange(
            new TimeSlotTasks { Date = "01-01-2020 10:00", Tasks = "Reader" },
            new TimeSlotTasks { Date = "01-01-2026 10:00", Tasks = "Reader Reader" });
        fixture.Context.SaveChanges();

        Assert.True(fixture.Service.DeleteAllTimeSlots());
        fixture.Context.ChangeTracker.Clear();
        Assert.Empty(fixture.Context.TimeSlotsTasks);
        Assert.True(fixture.Context.Accounts.Any(item => item.Id == account.Id));
        Assert.True(fixture.Context.AgentTaskConfigs.Any(item => item.AgentTaskStr == "Reader"));
        Assert.True(fixture.Service.DeleteAllTimeSlots());
    }

    [Fact]
    public void DeleteAllTimeSlotsRollsBackOnFailureAndReleasesLock()
    {
        using var fixture = new Fixture();
        fixture.Context.TimeSlotsTasks.AddRange(
            new TimeSlotTasks { Date = "01-01-2020 10:00", Tasks = "Reader" },
            new TimeSlotTasks { Date = "01-01-2026 10:00", Tasks = "Reader Reader" });
        fixture.Context.SaveChanges();
        fixture.Context.Database.ExecuteSqlRaw("CREATE TRIGGER FailDelete BEFORE DELETE ON TimeSlotsTasks WHEN OLD.Date = '01-01-2026 10:00' BEGIN SELECT RAISE(FAIL, 'test failure'); END;");

        Assert.ThrowsAny<Exception>(() => fixture.Service.DeleteAllTimeSlots());
        fixture.Context.ChangeTracker.Clear();
        Assert.Equal(2, fixture.Context.TimeSlotsTasks.Count());
        fixture.Context.Database.ExecuteSqlRaw("DROP TRIGGER FailDelete;");
        Assert.True(fixture.Service.DeleteAllTimeSlots());
        Assert.Empty(fixture.Context.TimeSlotsTasks);
    }

    [Fact]
    public void TimeSlotImportSkipsEmptyRowsAndPreservesRepeatedTasks()
    {
        using var fixture = new Fixture();
        fixture.Context.AgentTaskConfigs.Add(new AgentTaskConfig { AgentTaskStr = "Reader" });
        fixture.Context.TimeSlotsTasks.Add(new TimeSlotTasks { Date = "01-01-2020 10:00", Tasks = "Reader" });
        fixture.Context.SaveChanges();
        var path = Path.Combine(Path.GetTempPath(), $"scheduler-slots-{Guid.NewGuid():N}.xlsx");
        try
        {
            var workbook = new Workbook();
            var cells = workbook.Worksheets[0].Cells;
            cells[1, 0].PutValue("17-09-2026 14:35");
            cells[1, 1].PutValue("Reader Reader");
            cells[3, 0].PutValue("   ");
            cells[3, 1].PutValue(" ");
            cells[5, 0].PutValue("18-09-2026 09:00");
            cells[5, 1].PutValue("Reader");
            cells[6, 0].PutValue(" ");
            cells[6, 1].PutValue(" ");
            workbook.Save(path);
            fixture.Service.ImportTimeSlotsTasks(path);
            fixture.Context.ChangeTracker.Clear();
            var slots = fixture.Context.TimeSlotsTasks.OrderBy(slot => slot.Date).ToArray();
            Assert.Equal(2, slots.Length);
            Assert.Contains(slots, slot => slot.Date == "17-09-2026 14:35" && slot.Tasks == "Reader Reader");
            Assert.Contains(slots, slot => slot.Date == "18-09-2026 09:00" && slot.Tasks == "Reader");
        }
        finally { File.Delete(path); }
    }

    [Theory]
    [InlineData("Date", "Tasks")]
    [InlineData(" date ", " tasks ")]
    [InlineData("Date", null)]
    public void TimeSlotImportAcceptsExportHeaders(string dateHeader, string? taskHeader)
    {
        using var fixture = new Fixture();
        fixture.Context.AgentTaskConfigs.Add(new AgentTaskConfig { AgentTaskStr = "Reader" });
        fixture.Context.TimeSlotsTasks.Add(new TimeSlotTasks { Date = "01-01-2020 10:00", Tasks = "Reader" });
        fixture.Context.SaveChanges();
        var path = Path.Combine(Path.GetTempPath(), $"scheduler-slots-{Guid.NewGuid():N}.xlsx");
        try
        {
            var workbook = new Workbook();
            var cells = workbook.Worksheets[0].Cells;
            cells[0, 0].PutValue(dateHeader);
            cells[0, 1].PutValue(taskHeader);
            cells[1, 0].PutValue("17-09-2026 14:35");
            cells[1, 1].PutValue("Reader Reader");
            cells[2, 0].PutValue("18-09-2026 09:00");
            workbook.Save(path);
            fixture.Service.ImportTimeSlotsTasks(path);
            fixture.Context.ChangeTracker.Clear();
            var slots = fixture.Context.TimeSlotsTasks.ToArray();
            Assert.Equal(2, slots.Length);
            Assert.Contains(slots, slot => slot.Date == "17-09-2026 14:35" && slot.Tasks == "Reader Reader");
            Assert.Contains(slots, slot => slot.Date == "18-09-2026 09:00" && slot.Tasks == string.Empty);
        }
        finally { File.Delete(path); }
    }

    [Theory]
    [InlineData("Date", "Tasks", null, "at least one time slot")]
    [InlineData("Date", "Wrong", "17-09-2026 14:35", "Invalid date at row 1")]
    [InlineData("Date", "Tasks", "not a date", "Invalid date at row 2")]
    public void TimeSlotImportRejectsInvalidHeaderOrDataWithoutReplacingSlots(string dateHeader, string taskHeader, string? date, string message)
    {
        using var fixture = new Fixture();
        fixture.Context.TimeSlotsTasks.Add(new TimeSlotTasks { Date = "01-01-2020 10:00", Tasks = "Reader" });
        fixture.Context.SaveChanges();
        var path = Path.Combine(Path.GetTempPath(), $"scheduler-slots-{Guid.NewGuid():N}.xlsx");
        try
        {
            var workbook = new Workbook();
            workbook.Worksheets[0].Cells[0, 0].PutValue(dateHeader);
            workbook.Worksheets[0].Cells[0, 1].PutValue(taskHeader);
            if (date != null) workbook.Worksheets[0].Cells[1, 0].PutValue(date);
            workbook.Save(path);
            var error = Assert.Throws<AppException>(() => fixture.Service.ImportTimeSlotsTasks(path));
            Assert.Contains(message, error.Message);
            fixture.Context.ChangeTracker.Clear();
            var existing = Assert.Single(fixture.Context.TimeSlotsTasks);
            Assert.Equal("01-01-2020 10:00", existing.Date);
            Assert.Equal("Reader", existing.Tasks);
        }
        finally { File.Delete(path); }
    }

    [Fact]
    public void TimeSlotImportAllowsAnEmptyTaskColumn()
    {
        using var fixture = new Fixture();
        fixture.Context.TimeSlotsTasks.Add(new TimeSlotTasks { Date = "01-01-2020 10:00", Tasks = "Reader" });
        fixture.Context.SaveChanges();
        var path = Path.Combine(Path.GetTempPath(), $"scheduler-slots-{Guid.NewGuid():N}.xlsx");
        try
        {
            var workbook = new Workbook();
            var cells = workbook.Worksheets[0].Cells;
            cells[0, 0].PutValue("17-09-2026 14:35");
            cells[0, 1].PutValue(" ");
            cells[1, 0].PutValue("18-09-2026 09:00");
            workbook.Save(path);
            fixture.Service.ImportTimeSlotsTasks(path);
            fixture.Context.ChangeTracker.Clear();
            var slots = fixture.Context.TimeSlotsTasks.OrderBy(slot => slot.Date).ToArray();
            Assert.Equal(2, slots.Length);
            Assert.All(slots, slot => Assert.Equal(string.Empty, slot.Tasks));
            Assert.Contains(slots, slot => slot.Date == "17-09-2026 14:35");
            Assert.Contains(slots, slot => slot.Date == "18-09-2026 09:00");
        }
        finally { File.Delete(path); }
    }

    [Theory]
    [InlineData(" ", " ", "at least one time slot")]
    [InlineData(" ", "Reader", "Invalid date at row 3")]
    public void TimeSlotImportRejectsEmptyOrPartialDataWithoutReplacingExistingSlots(string date, string tasks, string message)
    {
        using var fixture = new Fixture();
        fixture.Context.AgentTaskConfigs.Add(new AgentTaskConfig { AgentTaskStr = "Reader" });
        fixture.Context.TimeSlotsTasks.Add(new TimeSlotTasks { Date = "01-01-2020 10:00", Tasks = "Reader" });
        fixture.Context.SaveChanges();
        var path = Path.Combine(Path.GetTempPath(), $"scheduler-slots-{Guid.NewGuid():N}.xlsx");
        try
        {
            var workbook = new Workbook();
            workbook.Worksheets[0].Cells[2, 0].PutValue(date);
            workbook.Worksheets[0].Cells[2, 1].PutValue(tasks);
            workbook.Save(path);
            var error = Assert.Throws<AppException>(() => fixture.Service.ImportTimeSlotsTasks(path));
            Assert.Contains(message, error.Message);
            fixture.Context.ChangeTracker.Clear();
            var existing = Assert.Single(fixture.Context.TimeSlotsTasks);
            Assert.Equal("01-01-2020 10:00", existing.Date);
            Assert.Equal("Reader", existing.Tasks);
        }
        finally { File.Delete(path); }
    }

    [Fact]
    public void EmptyImportPreservesAccounts()
    {
        using var fixture = new Fixture();
        var existing = fixture.Service.Create(Request("existing"));
        var path = Path.Combine(Path.GetTempPath(), $"scheduler-import-{Guid.NewGuid():N}.xlsx");
        try
        {
            new Workbook().Save(path);
            Assert.Throws<AppException>(() => fixture.Service.UploadUserAccounts(path));
            fixture.Context.ChangeTracker.Clear();
            Assert.Equal(existing.Id, Assert.Single(fixture.Context.Accounts).Id);
        }
        finally { File.Delete(path); }
    }

    [Fact]
    public void RegistrationAfterDeletingUsersKeepsExistingAdministrator()
    {
        using var fixture = new Fixture();
        var previous = fixture.Service.Create(Request("previous"));
        fixture.Context.Accounts.Single(account => account.Id == previous.Id).Role = Role.Admin;
        fixture.Context.SaveChanges();
        fixture.Service.DeleteAllUserAccounts();
        var registration = new RegisterRequest { Title = "Mx", FirstName = "New", LastName = "Example", Email = "new@example.test", Dob = "01-01-2000", Password = "password", ConfirmPassword = "password", AcceptTerms = true };
        Assert.True(fixture.Service.Register(registration, "http://localhost:4200").Succeeded);
        fixture.Context.ChangeTracker.Clear();
        var accounts = fixture.Context.Accounts.ToList();
        Assert.Equal(2, accounts.Count);
        Assert.Equal(Role.Admin, accounts.Single(account => account.Id == previous.Id).Role);
        Assert.Equal(Role.User, accounts.Single(account => account.Id != previous.Id).Role);
    }

    [Fact]
    public void UpdateCannotReparentAnAccount()
    {
        using var fixture = new Fixture();
        var root = fixture.Service.Create(Request("root"));
        var child = fixture.Service.Create(Request("child", root.Id));
        var update = System.Text.Json.JsonSerializer.Deserialize<AccountRequest>(
            "{\"parentAccountId\":\"other\",\"phoneNumber\":\"123\"}",
            new System.Text.Json.JsonSerializerOptions(System.Text.Json.JsonSerializerDefaults.Web))!;

        var response = fixture.Service.Update(child.Id, update);
        fixture.Context.ChangeTracker.Clear();
        Assert.Equal(AccountUpdateStatus.Success, response.Status);
        Assert.Equal(root.Id, response.Account.ParentAccountId);
        Assert.Equal(root.Id, fixture.Context.Accounts.Single(a => a.Id == child.Id).ParentAccountId);
    }

    [Fact]
    public void CreatesSpouseReferenceAndUpdateDistinguishesOmittedFromExplicitNull()
    {
        using var fixture = new Fixture();
        var spouse = fixture.Service.Create(Request("spouse"));
        var accountRequest = Request("account");
        accountRequest.SpouseAccountId = spouse.Id;
        var account = fixture.Service.Create(accountRequest);

        Assert.Equal(spouse.Id, account.SpouseAccountId);
        fixture.Context.ChangeTracker.Clear();
        Assert.Equal(spouse.Id, fixture.Context.Accounts.Single(a => a.Id == account.Id).SpouseAccountId);
        Assert.Equal(account.Id, fixture.Context.Accounts.Single(a => a.Id == spouse.Id).SpouseAccountId);

        var options = new System.Text.Json.JsonSerializerOptions(System.Text.Json.JsonSerializerDefaults.Web);
        var omittedUpdate = System.Text.Json.JsonSerializer.Deserialize<AccountRequest>("{\"dob\":\"01-01-2000\"}", options)!;
        Assert.False(omittedUpdate.SpouseAccountIdSpecified);
        Assert.Equal(spouse.Id, fixture.Service.Update(account.Id, omittedUpdate).Account.SpouseAccountId);

        var clearUpdate = System.Text.Json.JsonSerializer.Deserialize<AccountRequest>("{\"dob\":\"01-01-2000\",\"spouseAccountId\":null}", options)!;
        Assert.True(clearUpdate.SpouseAccountIdSpecified);
        Assert.Null(fixture.Service.Update(account.Id, clearUpdate).Account.SpouseAccountId);
        fixture.Context.ChangeTracker.Clear();
        Assert.Null(fixture.Context.Accounts.Single(a => a.Id == account.Id).SpouseAccountId);
        Assert.Null(fixture.Context.Accounts.Single(a => a.Id == spouse.Id).SpouseAccountId);
    }

    [Fact]
    public void ChangingSpouseDetachesBothFormerPartnersAndRepairsLegacyLinks()
    {
        using var fixture = new Fixture();
        var a = fixture.Service.Create(Request("a"));
        var b = fixture.Service.Create(Request("b"));
        var c = fixture.Service.Create(Request("c"));
        var d = fixture.Service.Create(Request("d"));
        var legacy = fixture.Service.Create(Request("legacy"));
        fixture.Service.Update(a.Id, SpouseUpdate(b.Id));
        fixture.Service.Update(c.Id, SpouseUpdate(d.Id));
        fixture.Context.Accounts.Single(x => x.Id == legacy.Id).SpouseAccountId = c.Id;
        fixture.Context.SaveChanges();

        fixture.Service.Update(a.Id, SpouseUpdate(c.Id));
        fixture.Context.ChangeTracker.Clear();
        var links = fixture.Context.Accounts.ToDictionary(x => x.Id, x => x.SpouseAccountId);
        Assert.Equal(c.Id, links[a.Id]);
        Assert.Equal(a.Id, links[c.Id]);
        Assert.Null(links[b.Id]);
        Assert.Null(links[d.Id]);
        Assert.Null(links[legacy.Id]);
    }

    [Fact]
    public void CreatingChildWithPairedRootDetachesFormerSpouse()
    {
        using var fixture = new Fixture();
        var parent = fixture.Service.Create(Request("parent"));
        var root = fixture.Service.Create(Request("root"));
        var former = fixture.Service.Create(Request("former"));
        fixture.Service.Update(root.Id, SpouseUpdate(former.Id));
        var request = Request("child", parent.Id);
        request.SpouseAccountId = root.Id;
        var child = fixture.Service.Create(request);
        fixture.Context.ChangeTracker.Clear();
        var links = fixture.Context.Accounts.ToDictionary(x => x.Id, x => x.SpouseAccountId);
        Assert.Equal(root.Id, links[child.Id]);
        Assert.Equal(child.Id, links[root.Id]);
        Assert.Null(links[former.Id]);
    }

    [Fact]
    public void FailedReciprocalWriteRollsBackAccountCreation()
    {
        using var fixture = new Fixture();
        var spouse = fixture.Service.Create(Request("spouse"));
        fixture.Context.Database.ExecuteSqlRaw("CREATE TRIGGER FailSpouseUpdate BEFORE UPDATE ON AspNetUsers BEGIN SELECT RAISE(FAIL, 'spouse update failed'); END;");
        var request = Request("new-account");
        request.SpouseAccountId = spouse.Id;
        Assert.Throws<DbUpdateException>(() => fixture.Service.Create(request));
        fixture.Context.ChangeTracker.Clear();
        Assert.Single(fixture.Context.Accounts);
        Assert.Null(fixture.Context.Accounts.Single().SpouseAccountId);
    }

    [Fact]
    public void FailedReassignmentRollsBackEverySpouseLink()
    {
        using var fixture = new Fixture();
        var a = fixture.Service.Create(Request("a"));
        var b = fixture.Service.Create(Request("b"));
        var c = fixture.Service.Create(Request("c"));
        fixture.Service.Update(a.Id, SpouseUpdate(b.Id));
        fixture.Context.Database.ExecuteSqlRaw("CREATE TRIGGER FailSpouseUpdate BEFORE UPDATE ON AspNetUsers BEGIN SELECT RAISE(FAIL, 'spouse update failed'); END;");
        Assert.Throws<DbUpdateException>(() => fixture.Service.Update(a.Id, SpouseUpdate(c.Id)));
        fixture.Context.ChangeTracker.Clear();
        var links = fixture.Context.Accounts.ToDictionary(x => x.Id, x => x.SpouseAccountId);
        Assert.Equal(b.Id, links[a.Id]);
        Assert.Equal(a.Id, links[b.Id]);
        Assert.Null(links[c.Id]);
    }

    [Fact]
    public void ChildCanSelectRootAndRootCanRepeatExistingChildButCannotSelectAnotherChild()
    {
        using var fixture = new Fixture();
        var parent = fixture.Service.Create(Request("parent"));
        var child = fixture.Service.Create(Request("child", parent.Id));
        var otherChild = fixture.Service.Create(Request("other-child", parent.Id));
        var root = fixture.Service.Create(Request("root"));
        fixture.Service.Update(child.Id, SpouseUpdate(root.Id));
        fixture.Context.ChangeTracker.Clear();
        Assert.Equal(child.Id, fixture.Service.Update(root.Id, SpouseUpdate(child.Id)).Account.SpouseAccountId);
        Assert.Equal(child.Id, fixture.Service.Update(root.Id, new AccountRequest { Dob = "01-01-2000" }).Account.SpouseAccountId);
        var error = fixture.Service.Update(root.Id, SpouseUpdate(otherChild.Id));
        Assert.Equal(AccountUpdateStatus.ValidationError, error.Status);
        Assert.Equal("Spouse account must be a top-level account", error.Message);
        fixture.Context.ChangeTracker.Clear();
        Assert.Equal(root.Id, fixture.Context.Accounts.Single(x => x.Id == child.Id).SpouseAccountId);
        Assert.Equal(child.Id, fixture.Context.Accounts.Single(x => x.Id == root.Id).SpouseAccountId);
    }

    [Fact]
    public void UpdateReturnsTypedFailuresAndPreservesStoredData()
    {
        using var fixture = new Fixture();
        var existing = fixture.Service.Create(Request("existing"));
        var account = fixture.Service.Create(Request("other"));
        var missing = fixture.Service.Update("missing", new AccountRequest { Dob = "01-01-2000" });
        Assert.Equal(AccountUpdateStatus.NotFound, missing.Status);
        Assert.Equal("Account not found", missing.Message);

        var duplicate = fixture.Service.Update(account.Id, new AccountRequest { Email = "existing@example.test", Dob = "01-01-2000" });
        Assert.Equal(AccountUpdateStatus.ValidationError, duplicate.Status);
        Assert.Equal("Another account already uses this email and date of birth. Accounts sharing an email must have different dates of birth. Please check the date of birth entered.", duplicate.Message);
        var spouse = fixture.Service.Update(account.Id, SpouseUpdate("missing"));
        Assert.Equal(AccountUpdateStatus.ValidationError, spouse.Status);
        Assert.Equal("Spouse account does not exist", spouse.Message);
        fixture.Context.ChangeTracker.Clear();
        Assert.Equal("other@example.test", fixture.Context.Accounts.Single(x => x.Id == account.Id).Email);
        Assert.Null(fixture.Context.Accounts.Single(x => x.Id == existing.Id).SpouseAccountId);
    }

    [Fact]
    public void IdentityValidationFailureRollsBackSpouseChanges()
    {
        using var fixture = new Fixture();
        var account = fixture.Service.Create(Request("account"));
        var spouse = fixture.Service.Create(Request("spouse"));
        var entity = fixture.Context.Accounts.Single(x => x.Id == account.Id);
        entity.UserName = null!;
        fixture.Context.SaveChanges();
        fixture.Context.ChangeTracker.Clear();

        var result = fixture.Service.Update(account.Id, SpouseUpdate(spouse.Id));
        Assert.Equal(AccountUpdateStatus.ValidationError, result.Status);
        Assert.Contains("username", result.Message, StringComparison.OrdinalIgnoreCase);
        fixture.Context.SaveChanges();
        fixture.Context.ChangeTracker.Clear();
        Assert.Null(fixture.Context.Accounts.Single(x => x.Id == account.Id).SpouseAccountId);
        Assert.Null(fixture.Context.Accounts.Single(x => x.Id == spouse.Id).SpouseAccountId);
    }

    private static AccountRequest SpouseUpdate(string? id) => new() { Dob = "01-01-2000", SpouseAccountId = id! };

    [Fact]
    public void RejectsInvalidSpouseAccountsAndSelfReferences()
    {
        using var fixture = new Fixture();
        var root = fixture.Service.Create(Request("root"));
        var child = fixture.Service.Create(Request("child", root.Id));
        var account = fixture.Service.Create(Request("account"));
        fixture.Context.Accounts.Add(new Account { Id = "admin", UserName = "admin", Role = Role.Admin, Created = DateTime.UtcNow });
        fixture.Context.SaveChanges();

        var unknown = Request("unknown-spouse");
        unknown.SpouseAccountId = "missing";
        var error = Assert.Throws<AppException>(() => fixture.Service.Create(unknown));
        Assert.Equal("Spouse account does not exist", error.Message);

        var childSpouse = Request("child-spouse");
        childSpouse.SpouseAccountId = child.Id;
        error = Assert.Throws<AppException>(() => fixture.Service.Create(childSpouse));
        Assert.Equal("Spouse account must be a top-level account", error.Message);

        var adminSpouse = Request("admin-spouse");
        adminSpouse.SpouseAccountId = "admin";
        var adminSpouseAccount = fixture.Service.Create(adminSpouse);
        Assert.Equal("admin", adminSpouseAccount.SpouseAccountId);

        var options = new System.Text.Json.JsonSerializerOptions(System.Text.Json.JsonSerializerDefaults.Web);
        var selfUpdate = System.Text.Json.JsonSerializer.Deserialize<AccountRequest>(
            $"{{\"dob\":\"01-01-2000\",\"spouseAccountId\":\"{account.Id}\"}}", options)!;
        var updateError = fixture.Service.Update(account.Id, selfUpdate);
        Assert.Equal(AccountUpdateStatus.ValidationError, updateError.Status);
        Assert.Equal("An account cannot be its own spouse", updateError.Message);
    }

    [Fact]
    public void DeleteClearsSurvivingSpouseReferences()
    {
        using var fixture = new Fixture();
        var target = fixture.Service.Create(Request("target"));
        var spouseRequest = Request("spouse");
        spouseRequest.SpouseAccountId = target.Id;
        var spouse = fixture.Service.Create(spouseRequest);
        var legacy = fixture.Service.Create(Request("legacy"));
        fixture.Context.Accounts.Single(account => account.Id == legacy.Id).SpouseAccountId = target.Id;
        fixture.Context.SaveChanges();
        fixture.Service.Delete(target.Id);
        fixture.Context.ChangeTracker.Clear();
        var survivors = fixture.Context.Accounts.ToList();
        Assert.Equal(2, survivors.Count);
        Assert.All(survivors, account => Assert.Null(account.SpouseAccountId));
        Assert.Contains(survivors, account => account.Id == spouse.Id);
        Assert.Contains(survivors, account => account.Id == legacy.Id);
    }

    [Theory]
    [InlineData("missing")]
    [InlineData("")]
    public void RejectsUnknownParentWithoutCreatingAccount(string parentId)
    {
        using var fixture = new Fixture();
        var error = Assert.Throws<AppException>(() => fixture.Service.Create(Request("child", parentId)));
        Assert.Equal("Parent account does not exist", error.Message);
        Assert.Empty(fixture.Context.Accounts);
    }

    [Fact]
    public void DeleteRequiresPermissionForDescendantsAndDeletesTheWholeTree()
    {
        using var fixture = new Fixture();
        var root = fixture.Service.Create(Request("root"));
        var child = fixture.Service.Create(Request("child", root.Id));
        var grandchild = fixture.Service.Create(Request("grandchild", child.Id));
        var grandchildEntity = fixture.Context.Accounts.Single(account => account.Id == grandchild.Id);
        grandchildEntity.Role = Role.Admin;
        grandchildEntity.Schedules = new List<Schedule> { new() };
        grandchildEntity.UserFunctions = new List<AgentTask> { new() { UserFunction = "task", Group = "group" } };
        grandchildEntity.RefreshTokens = new List<RefreshToken> { new() { Token = "test" } };
        fixture.Context.SaveChanges();
        var other = fixture.Service.Create(Request("other"));
        Assert.Throws<AppException>(() => fixture.Service.Delete(root.Id));
        fixture.Context.ChangeTracker.Clear();
        Assert.Equal(4, fixture.Context.Accounts.Count());
        fixture.Service.Delete(root.Id, deleteDescendants: true);
        fixture.Context.ChangeTracker.Clear();
        Assert.Equal(other.Id, Assert.Single(fixture.Context.Accounts).Id);
        Assert.Empty(fixture.Context.Schedules);
        Assert.Empty(fixture.Context.UserFunctions);
        Assert.Empty(fixture.Context.RefreshTokens);
    }

    [Fact]
    public void BulkDeleteRetainsAdminChildrenAndClearsDeletedParent()
    {
        using var fixture = new Fixture();
        var root = fixture.Service.Create(Request("root"));
        var child = fixture.Service.Create(Request("child", root.Id));
        fixture.Context.Accounts.Single(account => account.Id == child.Id).Role = Role.Admin;
        fixture.Context.SaveChanges();
        var remaining = fixture.Service.DeleteAllUserAccounts().ToArray();
        Assert.Equal(child.Id, Assert.Single(remaining).Id);
        fixture.Context.ChangeTracker.Clear();
        var admin = Assert.Single(fixture.Context.Accounts);
        Assert.Equal(child.Id, admin.Id);
        Assert.Null(admin.ParentAccountId);
    }

    [Fact]
    public void BulkDeleteRetainsAdministratorsAndClearsDeletedSpouse()
    {
        using var fixture = new Fixture();
        var target = fixture.Service.Create(Request("target"));
        var spouseRequest = Request("spouse");
        spouseRequest.SpouseAccountId = target.Id;
        var spouse = fixture.Service.Create(spouseRequest);
        fixture.Context.Accounts.Single(account => account.Id == spouse.Id).Role = Role.Admin;
        var otherAdmin = fixture.Service.Create(Request("other-admin"));
        fixture.Context.Accounts.Single(account => account.Id == otherAdmin.Id).Role = Role.Admin;
        fixture.Context.SaveChanges();
        var remaining = fixture.Service.DeleteAllUserAccounts().ToArray();
        Assert.Equal(2, remaining.Length);
        fixture.Context.ChangeTracker.Clear();
        var admins = fixture.Context.Accounts.ToList();
        Assert.Equal(2, admins.Count);
        Assert.Contains(admins, account => account.Id == otherAdmin.Id);
        Assert.Null(admins.Single(account => account.Id == spouse.Id).SpouseAccountId);
    }

    [Fact]
    public void FailedDeletionRollsBackRelationshipsAndAccounts()
    {
        using var fixture = new Fixture();
        var target = fixture.Service.Create(Request("target"));
        var spouseRequest = Request("spouse");
        spouseRequest.SpouseAccountId = target.Id;
        var spouse = fixture.Service.Create(spouseRequest);
        fixture.Context.Database.ExecuteSqlRaw("CREATE TABLE OtherReference (AccountId TEXT REFERENCES AspNetUsers(Id));");
        fixture.Context.Database.ExecuteSqlInterpolated($"INSERT INTO OtherReference VALUES ({target.Id})");
        Assert.Throws<DbUpdateException>(() => fixture.Service.Delete(target.Id));
        Assert.Equal(target.Id, fixture.Context.Accounts.Single(account => account.Id == spouse.Id).SpouseAccountId);
        Assert.Equal(2, fixture.Context.Accounts.Count());
    }

    [Fact]
    public void BulkDeletionFailureRollsBackAdminLinksAndAccounts()
    {
        using var fixture = new Fixture();
        var root = fixture.Service.Create(Request("root"));
        var child = fixture.Service.Create(Request("admin-child", root.Id));
        fixture.Context.Accounts.Single(account => account.Id == child.Id).Role = Role.Admin;
        fixture.Context.SaveChanges();
        fixture.Context.Database.ExecuteSqlRaw("CREATE TABLE OtherReference (AccountId TEXT REFERENCES AspNetUsers(Id));");
        fixture.Context.Database.ExecuteSqlInterpolated($"INSERT INTO OtherReference VALUES ({root.Id})");
        Assert.Throws<DbUpdateException>(() => fixture.Service.DeleteAllUserAccounts());
        Assert.Equal(root.Id, fixture.Context.Accounts.Single(account => account.Id == child.Id).ParentAccountId);
        Assert.Equal(2, fixture.Context.Accounts.Count());
    }

    [Fact]
    public void DeleteHandlesLegacyParentCycles()
    {
        using var fixture = new Fixture();
        var root = fixture.Service.Create(Request("root"));
        var child = fixture.Service.Create(Request("child", root.Id));
        fixture.Context.Accounts.Single(account => account.Id == root.Id).ParentAccountId = child.Id;
        fixture.Context.SaveChanges();
        fixture.Service.Delete(root.Id, deleteDescendants: true);
        fixture.Context.ChangeTracker.Clear();
        Assert.Empty(fixture.Context.Accounts);
    }

    [Fact]
    public void DatabaseRejectsParentDeletionEvenWhenChildrenAreTracked()
    {
        using var fixture = new Fixture();
        var root = fixture.Service.Create(Request("root"));
        var child = fixture.Service.Create(Request("child", root.Id));
        fixture.Context.ChangeTracker.Clear();
        var parentEntity = fixture.Context.Accounts.Single(a => a.Id == root.Id);
        fixture.Context.Accounts.Single(a => a.Id == child.Id);
        fixture.Context.Accounts.Remove(parentEntity);
        Assert.Throws<DbUpdateException>(() => fixture.Context.SaveChanges());
        fixture.Context.ChangeTracker.Clear();
        Assert.Equal(root.Id, fixture.Context.Accounts.Single(a => a.Id == child.Id).ParentAccountId);
        Assert.Equal(2, fixture.Context.Accounts.Count());
        Assert.Throws<SqliteException>(() => fixture.Context.Database.ExecuteSqlInterpolated($"DELETE FROM AspNetUsers WHERE Id = {root.Id}"));
    }

    [Fact]
    public void MigrationPreservesExistingAccountsAndAddsForeignKey()
    {
        using var fixture = new Fixture(migrate: false);
        var migrator = fixture.Context.GetService<IMigrator>();
        migrator.Migrate("20261003170604_CreateInit");
        fixture.Context.Database.ExecuteSqlRaw("INSERT INTO AspNetUsers (Id, AcceptTerms, Role, Created, NotifyWeekBefore, NotifyThreeDaysBefore, MfaEnabled, EmailConfirmed, PhoneNumberConfirmed, TwoFactorEnabled, LockoutEnabled, AccessFailedCount) VALUES ('old', 0, 0, '2026-01-01', 1, 1, 0, 0, 0, 0, 0, 0)");
        migrator.Migrate();
        Assert.Null(fixture.Context.Accounts.Single(a => a.Id == "old").ParentAccountId);
        Assert.Null(fixture.Context.Accounts.Single(a => a.Id == "old").SpouseAccountId);
        Assert.Throws<SqliteException>(() => fixture.Context.Database.ExecuteSqlRaw("UPDATE AspNetUsers SET ParentAccountId = 'missing' WHERE Id = 'old'"));
        Assert.Throws<SqliteException>(() => fixture.Context.Database.ExecuteSqlRaw("UPDATE AspNetUsers SET SpouseAccountId = 'missing' WHERE Id = 'old'"));
    }

    private static void AddAccountHeaders(Workbook workbook)
    {
        var headers = new[] { "Title", "First Name", "Last Name", "Email", "Phone Number", "Date of Birth", "Password", "Tasks", "Team Group", "Parent Row", "Spouse Row" };
        for (var column = 0; column < headers.Length; column++)
            workbook.Worksheets[0].Cells[0, column].PutValue(headers[column]);
    }

    private static void AddImportRow(Workbook workbook, int row, string name, string email, int day, int? parent = null, int? spouse = null)
    {
        var cells = workbook.Worksheets[0].Cells;
        cells[row, 0].PutValue("Mx");
        cells[row, 1].PutValue(name);
        cells[row, 2].PutValue("Example");
        cells[row, 3].PutValue(email);
        cells[row, 5].PutValue(new DateTime(2000, 1, day));
        var style = workbook.CreateStyle();
        style.Number = 14;
        cells[row, 5].SetStyle(style);
        cells[row, 6].PutValue("password");
        cells[row, 7].PutValue("Acolyte");
        if (parent.HasValue) cells[row, 9].PutValue(parent.Value);
        if (spouse.HasValue) cells[row, 10].PutValue(spouse.Value);
    }

    private static CreateRequest Request(string name, string? parentId = null) => new()
    {
        Title = "Mx",
        FirstName = name,
        LastName = "Example",
        Role = "User",
        Email = name + "@example.test",
        Dob = "01-01-2000",
        Password = "password",
        ConfirmPassword = "password",
        ParentAccountId = parentId!
    };

    private sealed class RecordingEmailService : IEmailService
    {
        public List<string> Messages { get; } = new();

        public Task<bool> SendEmailAsync(string to, string subject, string body)
        {
            Messages.Add(subject);
            return Task.FromResult(true);
        }
    }

    private sealed class Fixture : IDisposable
    {
        private readonly SqliteConnection _connection;
        private readonly ServiceProvider _provider;
        public DataContext Context { get; }
        public AccountService Service { get; }
        public RecordingEmailService Email { get; } = new();

        public Fixture(bool migrate = true, Dictionary<string, string?>? weekendRules = null)
        {
            var connectionString = $"Data Source={Guid.NewGuid():N};Mode=Memory;Cache=Shared;Foreign Keys=True";
            _connection = new SqliteConnection(connectionString);
            _connection.Open();
            var settings = new Dictionary<string, string?>
            {
                ["ConnectionStrings:WebApiDatabase"] = connectionString
            };
            foreach (var rule in weekendRules ?? new Dictionary<string, string?>
            {
                ["WeekendTimeSlots:Saturday:0"] = "06:00",
                ["WeekendTimeSlots:Sunday:0"] = "08:30",
                ["WeekendTimeSlots:Sunday:1"] = "10:00"
            }) settings.Add(rule.Key, rule.Value);
            var configuration = new ConfigurationBuilder().AddInMemoryCollection(settings).Build();
            var services = new ServiceCollection();
            services.AddLogging();
            services.AddSingleton<IConfiguration>(configuration);
            services.AddDbContext<DataContext>();
            services.AddIdentityCore<Account>().AddEntityFrameworkStores<DataContext>();
            _provider = services.BuildServiceProvider();
            Context = _provider.GetRequiredService<DataContext>();
            if (migrate)
                Context.Database.Migrate();
            var mapper = new MapperConfiguration(cfg => cfg.AddProfile<AutoMapperProfile>(), NullLoggerFactory.Instance).CreateMapper();
            Service = new AccountService(Context, mapper, Options.Create(new AppSettings()), Email, null!, null!,
                _provider.GetRequiredService<UserManager<Account>>(), configuration,
                _provider.GetRequiredService<IUserStore<Account>>(), null!, NullLogger<AccountService>.Instance);
        }

        public void Dispose()
        {
            _provider.Dispose();
            _connection.Dispose();
        }
    }
}
