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
        Assert.Throws<SqliteException>(() => fixture.Context.Database.ExecuteSqlRaw("UPDATE AspNetUsers SET ParentAccountId = 'missing' WHERE Id = 'old'"));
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
