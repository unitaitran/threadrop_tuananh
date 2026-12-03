using Threadrop.Api.Data;
namespace Threadrop.Api.Repositories;
public interface IUploadRepository { Task SaveAsync(); }
public class UploadRepository(AppDb db) : IUploadRepository
{
    public async Task SaveAsync() => await db.SaveChangesAsync();
}
