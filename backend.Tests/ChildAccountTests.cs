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
    public void ImportRejectsSharedEmailsBeforeDeletingExistingAccounts()
    {
        using var fixture = new Fixture();
        var existing = fixture.Service.Create(Request("existing"));
        var path = Path.Combine(Path.GetTempPath(), $"scheduler-import-{Guid.NewGuid():N}.xlsx");
        try
        {
            var workbook = new Workbook();
            var cells = workbook.Worksheets[0].Cells;
            cells[0, 3].PutValue("shared@example.test");
            cells[0, 5].PutValue(new DateTime(2000, 1, 1));
            cells[1, 3].PutValue("SHARED@example.test");
            cells[1, 5].PutValue(new DateTime(2000, 1, 2));
            var dateStyle = workbook.CreateStyle();
            dateStyle.Number = 14;
            cells[0, 5].SetStyle(dateStyle);
            cells[1, 5].SetStyle(dateStyle);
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
    public void DeleteProtectsSpouseTargetsAndAllowsDeletingTheReferencingAccount()
    {
        using var fixture = new Fixture();
        var target = fixture.Service.Create(Request("target"));
        var spouseRequest = Request("spouse");
        spouseRequest.SpouseAccountId = target.Id;
        var spouse = fixture.Service.Create(spouseRequest);

        var error = Assert.Throws<AppException>(() => fixture.Service.Delete(target.Id));
        Assert.Equal("Cannot delete an account referenced as a spouse", error.Message);
        Assert.Equal(target.Id, fixture.Context.Accounts.Single(a => a.Id == spouse.Id).SpouseAccountId);
        fixture.Context.ChangeTracker.Clear();
        Assert.Throws<SqliteException>(() => fixture.Context.Database.ExecuteSqlInterpolated($"DELETE FROM AspNetUsers WHERE Id = {target.Id}"));

        Assert.Throws<AppException>(() => fixture.Service.Delete(spouse.Id));
        fixture.Service.Update(spouse.Id, SpouseUpdate(null));
        fixture.Service.Delete(spouse.Id);
        fixture.Service.Delete(target.Id);
        Assert.Empty(fixture.Context.Accounts);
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
    public void DeleteGuardsParentAndAllowsLeafDeletion()
    {
        using var fixture = new Fixture();
        var root = fixture.Service.Create(Request("root"));
        var child = fixture.Service.Create(Request("child", root.Id));
        var grandchild = fixture.Service.Create(Request("grandchild", child.Id));

        Assert.Throws<AppException>(() => fixture.Service.Delete(root.Id));
        Assert.Throws<AppException>(() => fixture.Service.Delete(child.Id));
        fixture.Context.ChangeTracker.Clear();
        Assert.Equal(3, fixture.Context.Accounts.Count());
        fixture.Service.Delete(grandchild.Id);
        fixture.Service.Delete(child.Id);
        fixture.Service.Delete(root.Id);
        Assert.Empty(fixture.Context.Accounts);
    }

    [Fact]
    public void BulkDeleteDoesNotOrphanChildrenOrPartiallyDelete()
    {
        using var fixture = new Fixture();
        var root = fixture.Service.Create(Request("root"));
        fixture.Service.Create(Request("child", root.Id));
        fixture.Service.Create(Request("unrelated"));

        Assert.Throws<AppException>(() => fixture.Service.DeleteAllUserAccounts());
        fixture.Context.ChangeTracker.Clear();
        Assert.Equal(3, fixture.Context.Accounts.Count());
    }

    [Fact]
    public void BulkDeleteDoesNotDeleteSpouseLinkedAccountsOrPartiallyDelete()
    {
        using var fixture = new Fixture();
        var target = fixture.Service.Create(Request("target"));
        var spouseRequest = Request("spouse");
        spouseRequest.SpouseAccountId = target.Id;
        fixture.Service.Create(spouseRequest);
        fixture.Service.Create(Request("unrelated"));

        var error = Assert.Throws<AppException>(() => fixture.Service.DeleteAllUserAccounts());
        Assert.Equal("Cannot delete an account referenced as a spouse", error.Message);
        fixture.Context.ChangeTracker.Clear();
        Assert.Equal(3, fixture.Context.Accounts.Count());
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

        public Fixture(bool migrate = true)
        {
            var connectionString = $"Data Source={Guid.NewGuid():N};Mode=Memory;Cache=Shared;Foreign Keys=True";
            _connection = new SqliteConnection(connectionString);
            _connection.Open();
            var configuration = new ConfigurationBuilder().AddInMemoryCollection(new Dictionary<string, string?>
            {
                ["ConnectionStrings:WebApiDatabase"] = connectionString
            }).Build();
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
