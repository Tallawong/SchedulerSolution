namespace WebApi.Entities
{
    public class UnavailabilityPeriod
    {
        public int Id { get; set; }
        public string AccountId { get; set; }
        public string Start { get; set; }
        public string End { get; set; }
    }
}
