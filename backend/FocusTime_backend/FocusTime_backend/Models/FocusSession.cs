using System;
using System.Collections.Generic;
using System.Linq;
using System.Text;
using System.Threading.Tasks;

namespace FocusTime_backend.Models
{
    public class FocusSession
    {
        public int Id { get; set; }
        public string ProcessName { get; set; }
        public string WindowTitle { get; set; }
        public DateTime StartTime { get; set; }
        public double DurationInSeconds { get; set; }
    }
}
