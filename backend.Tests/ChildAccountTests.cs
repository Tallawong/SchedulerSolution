using System;
using System.Collections.Generic;
using System.Linq;
using AutoMapper;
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
        Assert.Equal(root.Id, response.ParentAccountId);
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
        Assert.Equal(spouse.Id, fixture.Service.Update(account.Id, omittedUpdate).SpouseAccountId);

        var clearUpdate = System.Text.Json.JsonSerializer.Deserialize<AccountRequest>("{\"dob\":\"01-01-2000\",\"spouseAccountId\":null}", options)!;
        Assert.True(clearUpdate.SpouseAccountIdSpecified);
        Assert.Null(fixture.Service.Update(account.Id, clearUpdate).SpouseAccountId);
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
        Assert.Equal(child.Id, fixture.Service.Update(root.Id, SpouseUpdate(child.Id)).SpouseAccountId);
        Assert.Equal(child.Id, fixture.Service.Update(root.Id, new AccountRequest { Dob = "01-01-2000" }).SpouseAccountId);
        var error = Assert.Throws<AppException>(() => fixture.Service.Update(root.Id, SpouseUpdate(otherChild.Id)));
        Assert.Equal("Spouse account must be a top-level account", error.Message);
        fixture.Context.ChangeTracker.Clear();
        Assert.Equal(root.Id, fixture.Context.Accounts.Single(x => x.Id == child.Id).SpouseAccountId);
        Assert.Equal(child.Id, fixture.Context.Accounts.Single(x => x.Id == root.Id).SpouseAccountId);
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
        error = Assert.Throws<AppException>(() => fixture.Service.Update(account.Id, selfUpdate));
        Assert.Equal("An account cannot be its own spouse", error.Message);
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

    private sealed class Fixture : IDisposable
    {
        private readonly SqliteConnection _connection;
        private readonly ServiceProvider _provider;
        public DataContext Context { get; }
        public AccountService Service { get; }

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
            Service = new AccountService(Context, mapper, Options.Create(new AppSettings()), null!, null!, null!,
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
