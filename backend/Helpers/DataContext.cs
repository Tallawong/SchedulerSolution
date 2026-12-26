using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using System.Configuration;
using System.ComponentModel.DataAnnotations.Schema;
using System.Linq;
using WebApi.Entities;
using Microsoft.AspNetCore.Identity.EntityFrameworkCore;
using System.Reflection;

namespace WebApi.Helpers
{
    public class DataContext : IdentityDbContext<Account>
    {
        public DbSet<SystemInfo> SystemInformation { get; set; }

        public DbSet<Account> Accounts { get; set; }
        public DbSet<Schedule> Schedules { get; set; }

        public DbSet<AgentTask> UserFunctions { get; set; }
        public DbSet<SchedulePoolElement> SchedulePoolElements { get; set; }

        public DbSet<RefreshToken> RefreshTokens { get; set; }

        public DbSet<TimeSlotTasks> TimeSlotsTasks { get; set; }

        public DbSet<AgentTaskConfig> AgentTaskConfigs { get; set; }
        public DbSet<UnavailabilityPeriod> UnavailabilityPeriods { get; set; }

        private readonly IConfiguration Configuration;


        //public DataContext(IConfiguration configuration)
        //{
        //    Configuration = configuration;

        //}

        public DataContext(IConfiguration configuration, DbContextOptions options) : base(options)
        {
            Configuration = configuration;
        }

        protected override void OnConfiguring(DbContextOptionsBuilder options)
        {
            // connect to sqlite database
            options.UseSqlite(Configuration.GetConnectionString("WebApiDatabase"));
        }
        protected override void OnModelCreating(ModelBuilder modelBuilder)
        {
            base.OnModelCreating(modelBuilder);
            modelBuilder.Entity<Account>()
                .HasOne<Account>()
                .WithMany()
                .HasForeignKey(a => a.ParentAccountId)
                .OnDelete(DeleteBehavior.ClientNoAction);
            modelBuilder.Entity<Account>()
                .HasOne<Account>()
                .WithMany()
                .HasForeignKey(a => a.SpouseAccountId)
                .OnDelete(DeleteBehavior.ClientNoAction);
            //modelBuilder.Entity<Account>().HasMany(e => e.RefreshTokens).WithOne(e => e.Account).IsRequired();
            modelBuilder.Entity<SystemInfo>().HasData(
            new SystemInfo
            {
                Id = 1,
                NoOfEmailsSentDayily = 1,
                autoEmail = false
            });

            modelBuilder.Entity<AgentTaskConfig>().HasData(
            new AgentTaskConfig
            {
                AgentTaskStr = "Acolyte",
                IsGroup = false,
            });
            modelBuilder.Entity<AgentTaskConfig>().HasData(
            new AgentTaskConfig
            {
                AgentTaskStr = "EMHC",
                IsGroup = false,
            });
            modelBuilder.Entity<AgentTaskConfig>().HasData(
            new AgentTaskConfig
            {
                AgentTaskStr = "MAS",
                IsGroup = false,
            });
            modelBuilder.Entity<AgentTaskConfig>().HasData(
            new AgentTaskConfig
            {
                AgentTaskStr = "Reader1",
                IsGroup = false,
            });
            modelBuilder.Entity<AgentTaskConfig>().HasData(
            new AgentTaskConfig
            {
                AgentTaskStr = "Reader2",
                IsGroup = false,
            });

            modelBuilder.Entity<AgentTaskConfig>().HasData(
            new AgentTaskConfig
            {
                AgentTaskStr = "Cleaner",
                IsGroup = true,
            });
            modelBuilder.Entity<AgentTaskConfig>().HasData(
            new AgentTaskConfig
            {
                AgentTaskStr = "Choir",
                IsGroup = true,
            });
            modelBuilder.Entity<AgentTaskConfig>().HasData(
            new AgentTaskConfig
            {
                AgentTaskStr = "Welcomer",
                IsGroup = true,
            });
            modelBuilder.Entity<AgentTaskConfig>().HasData(
            new AgentTaskConfig
            {
                AgentTaskStr = "Collector",
                IsGroup = true,
            });

            modelBuilder.Entity<Account>()
                .HasMany<Schedule>(a => a.Schedules)
                .WithOne()
                .OnDelete(DeleteBehavior.ClientCascade);
            modelBuilder.Entity<Account>()
                .HasMany<AgentTask>(a => a.UserFunctions)
                .WithOne()
                .OnDelete(DeleteBehavior.ClientCascade);
            modelBuilder.Entity<Account>()
                .HasMany<RefreshToken>(a => a.RefreshTokens)
                .WithOne(r => r.Account)
                .OnDelete(DeleteBehavior.ClientCascade);
            modelBuilder.Entity<UnavailabilityPeriod>()
                .HasOne<Account>()
                .WithMany(a => a.UnavailabilityPeriods)
                .HasForeignKey(p => p.AccountId)
                .IsRequired()
                .OnDelete(DeleteBehavior.Cascade);
            modelBuilder.Entity<UnavailabilityPeriod>().Property(p => p.Start).IsRequired();
            modelBuilder.Entity<UnavailabilityPeriod>().Property(p => p.End).IsRequired();
        }
        public bool IsDisposed()
        {
            bool result = true;
            var typeDbContext = typeof(DbContext);
            var isDisposedTypeField = typeDbContext.GetField("_disposed", BindingFlags.NonPublic | BindingFlags.Instance);

            if (isDisposedTypeField != null)
            {
                result = (bool)isDisposedTypeField.GetValue(this);
            }

            return result;
        }
    }
}