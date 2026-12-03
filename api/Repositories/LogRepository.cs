using Threadrop.Api.Data;
using Threadrop.Api.Domain;
namespace Threadrop.Api.Repositories;
public interface ILogRepository
{
    void AddAudit(AuditLog log);
    void AddEmail(EmailLog log);
}
public class LogRepository(AppDb db) : ILogRepository
{
    public void AddAudit(AuditLog log) => db.AuditLogs.Add(log);
    public void AddEmail(EmailLog log) => db.EmailLogs.Add(log);
}
