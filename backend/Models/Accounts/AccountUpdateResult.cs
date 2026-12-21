namespace WebApi.Models.Accounts
{
    public enum AccountUpdateStatus
    {
        Success,
        NotFound,
        ValidationError
    }

    public sealed class AccountUpdateResult
    {
        private AccountUpdateResult(AccountUpdateStatus status, AccountResponse account, string message)
        {
            Status = status;
            Account = account;
            Message = message;
        }

        public AccountUpdateStatus Status { get; }
        public AccountResponse Account { get; }
        public string Message { get; }

        public static AccountUpdateResult Success(AccountResponse account) => new(AccountUpdateStatus.Success, account, null);
        public static AccountUpdateResult NotFound(string message) => new(AccountUpdateStatus.NotFound, null, message);
        public static AccountUpdateResult ValidationError(string message) => new(AccountUpdateStatus.ValidationError, null, message);
    }
}
