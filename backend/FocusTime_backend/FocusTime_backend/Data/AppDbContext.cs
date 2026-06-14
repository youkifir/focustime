using FocusTime_backend.Models;
using Microsoft.EntityFrameworkCore;
using System;
using System.Collections.Generic;
using System.Linq;
using System.Text;
using System.Threading.Tasks;

namespace FocusTime_backend.Data
{
    public class AppDbContext : DbContext
    {
        public DbSet<FocusSession> Sessions { get; set; }
        protected override void OnConfiguring(DbContextOptionsBuilder optionsBuilder)
        {
            string appData = Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData);
            string appFolder = Path.Combine(appData, "FocusTime");
            Directory.CreateDirectory(appFolder);
            string dbPath = Path.Combine(appFolder, "focus.db");
            optionsBuilder.UseSqlite($"Data Source={dbPath}");
        }
    }
}
