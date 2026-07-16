import React, { useState, useEffect } from 'react';
import { Calendar, Plus, Clock, Smile, X, Trash2, Sparkles, Loader2 } from 'lucide-react';
import axios from 'axios';

export default function App() {
  const [schedules, setSchedules] = useState([]);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [promptText, setPromptText] = useState('');
  const [isLoading, setIsLoading] = useState(false); // Solusi anti double-click
  const userId = 1;

  const getTodayString = (offsetDays = 0) => {
    const d = new Date();
    d.setDate(d.getDate() + offsetDays);
    return d.toISOString().split('T')[0];
  };

  const [selectedDate, setSelectedDate] = useState(getTodayString());

  const dates = Array.from({ length: 7 }, (_, i) => {
    const d = new Date();
    d.setDate(d.getDate() - 3 + i); 
    return {
      day: d.toLocaleDateString('en-US', { weekday: 'short' }),
      fullDate: d.toISOString().split('T')[0],
      num: d.getDate()
    };
  });

  const fetchSchedules = async () => {
    try {
      const response = await axios.get(`http://localhost:5000/api/schedules?user_id=${userId}&date=${selectedDate}`);
      if (response.data.success) {
        setSchedules(response.data.data);
      }
    } catch (error) {
      console.error("Gagal memuat jadwal:", error);
    }
  };

  useEffect(() => {
    fetchSchedules();
  }, [selectedDate]);

  // SOLUSI BUG 1: Pemicu Notifikasi Perpanjangan HANYA di Hari Terakhir Nyata
  // SOLUSI PASTI: Notifikasi hanya terpicu jika user sedang membuka HARI TERAKHIR rutinitas
  useEffect(() => {
    const checkEndOfWeekNotification = () => {
      // Filter tugas yang aktif, punya group_key, dan memiliki data tanggal akhir rutinitas
      const activeTasks = schedules.filter(t => !t.is_rest_time && t.group_key && t.routine_end_date);
      if (activeTasks.length === 0) return;

      const uniqueGroups = [...new Set(activeTasks.map(task => task.group_key))];

      uniqueGroups.forEach(groupKey => {
        const representativeTask = activeTasks.find(t => t.group_key === groupKey);
        
        // Konversi format tanggal routine_end_date dari database (YYYY-MM-DDTHH:mm:ss.zzzZ) ke YYYY-MM-DD
        const formattedEndDate = representativeTask.routine_end_date.split('T')[0];
        
        // CEK SYARAT UTAMA: Apakah tanggal yang sedang diklik user (selectedDate) SAMA DENGAN tanggal hari ke-7?
        if (selectedDate === formattedEndDate) {
          const sessionKey = `notif_triggered_${groupKey}`;
          
          // Pastikan belum pernah diklik OK/Cancel pada sesi browser saat ini
          if (!sessionStorage.getItem(sessionKey)) {
            sessionStorage.setItem(sessionKey, 'true');

            setTimeout(() => {
              const jawab = window.confirm(
                `[AI Sekretaris] Hari ini adalah batas akhir rangkaian rutinitasmu.\n\n` +
                `Apakah kamu ingin menjadwalkan kegiatan terkait "${representativeTask.title.substring(0, 25)}..." untuk 7 hari ke depan lagi?`
              );
              
              if (jawab) {
                extendScheduleSevenDays(representativeTask.title);
              } else {
                alert("Baik, rangkaian rutinitas ini tidak diperpanjang.");
              }
            }, 1000);
          }
        }
      });
    };

    if (schedules.length > 0) {
      checkEndOfWeekNotification();
    }
  }, [schedules, selectedDate]);

  const extendScheduleSevenDays = async (title) => {
    try {
      const besok = getTodayString(1);
      await axios.post('http://localhost:5000/api/schedules/ai-generate', {
        user_id: userId,
        prompt_text: `Lanjutkan rutinitas kegiatan ${title.substring(0, 20)} untuk 7 hari kedepan lagi`,
        current_date: besok
      });
      alert("✨ AI telah memperpanjang jadwal rutinitasmu untuk 7 hari ke depan!");
      fetchSchedules();
    } catch (error) {
      alert("Gagal memperpanjang jadwal.");
    }
  };

  const handleSubmitSchedule = async (e) => {
    e.preventDefault();
    if (isLoading) return; // Mencegah double klik jika sedang loading

    setIsLoading(true); // Aktifkan loading
    try {
      const response = await axios.post('http://localhost:5000/api/schedules/ai-generate', {
        user_id: userId,
        prompt_text: promptText,
        current_date: selectedDate
      });
      if (response.data.success) {
        // Simpan tanggal pembuatan grup agar tidak langsung memicu notif perpanjangan di hari yang sama
        if (response.data.group_key) {
          sessionStorage.setItem(`created_date_${response.data.group_key}`, selectedDate);
        }
        alert(response.data.message);
        setIsModalOpen(false);
        setPromptText('');
        fetchSchedules();
      }
    } catch (error) {
      alert("Eror AI: " + (error.response?.data?.message || error.message));
    } finally {
      setIsLoading(false); // Matikan loading setelah selesai
    }
  };

  const handleDelete = async (id, hasGroup) => {
    let deleteAll = false;
    if (hasGroup) {
      deleteAll = window.confirm("Hapus Rangkaian Kegiatan?\n\nKlik 'OK' untuk menghapus SELURUH rangkaian 7 hari untuk KATEGORI KEGIATAN SEJENIS ini,\natau 'Cancel' untuk menghapus hari ini saja.");
    } else {
      if (!window.confirm("Hapus kegiatan ini?")) return;
    }

    try {
      await axios.delete(`http://localhost:5000/api/schedules/${id}?delete_all_group=${deleteAll}`);
      alert("Jadwal berhasil diperbarui.");
      fetchSchedules();
    } catch (error) {
      alert("Gagal menghapus jadwal.");
    }
  };

  const getCardStyle = (item) => {
    if (item.is_rest_time) {
      return { bg: 'bg-slate-800/60 text-slate-400 border border-dashed border-slate-700/60', badge: 'text-slate-400 bg-slate-700/50' };
    }
    return { bg: 'bg-[#d8f8c4] text-slate-900', badge: 'text-green-800 bg-green-200/60' };
  };

  return (
    <div className="flex h-screen bg-[#0f172a] text-slate-100 font-sans overflow-hidden">
      
      {/* SIDEBAR */}
      <aside className="w-64 bg-[#1e293b] p-6 flex flex-col justify-between border-r border-slate-800">
        <div>
          <div className="flex items-center gap-3 mb-8">
            <Calendar className="w-8 h-8 text-emerald-400" />
            <h1 className="text-xl font-bold tracking-wider text-white">AutoSched</h1>
          </div>
          <button 
            onClick={() => setIsModalOpen(true)}
            className="w-full bg-emerald-500 hover:bg-emerald-600 text-slate-950 font-bold py-3 px-4 rounded-xl flex items-center justify-center gap-2 transition mb-6 shadow-lg"
          >
            <Plus className="w-5 h-5" /> Tambah Kegiatan
          </button>
          <nav className="space-y-1">
            <div className="px-4 py-3 rounded-xl bg-slate-800 text-white font-medium cursor-pointer">Dashboard</div>
            <div className="px-4 py-3 rounded-xl text-slate-400 hover:bg-slate-800/40 cursor-pointer">Kategori</div>
          </nav>
        </div>
        <div className="p-4 bg-slate-800/50 rounded-xl flex items-center gap-3">
          <div className="w-10 h-10 rounded-full bg-emerald-400 text-slate-950 flex items-center justify-center font-bold">T</div>
          <div>
            <p className="text-sm font-semibold text-white">Teguh</p>
            <p className="text-xs text-slate-400">AI Secretary Mode</p>
          </div>
        </div>
      </aside>

      {/* MAIN CONTENT */}
      <main className="flex-1 flex flex-col overflow-y-auto">
        <header className="p-6 border-b border-slate-800 bg-[#0f172a]/80 backdrop-blur sticky top-0 z-10">
          <div>
            <h2 className="text-2xl font-bold text-white">My Tasks</h2>
            <p className="text-slate-400 text-sm">Hari Ini: {new Date().toLocaleDateString('id-ID', { day: 'numeric', month: 'long', year: 'numeric' })}</p>
          </div>
        </header>

        <div className="p-8 max-w-5xl w-full mx-auto space-y-8">
          
          {/* TANGGAL HORIZONTAL */}
          <div className="flex justify-between bg-[#1e293b] p-3 rounded-2xl border border-slate-800/50">
            {dates.map((d) => (
              <button
                key={d.fullDate}
                onClick={() => setSelectedDate(d.fullDate)}
                className={`flex flex-col items-center justify-center w-16 py-3 rounded-xl transition ${
                  selectedDate === d.fullDate
                    ? 'bg-[#d7f7c2] text-slate-950 font-bold shadow-md scale-105'
                    : 'text-slate-400 hover:text-white hover:bg-slate-800/50'
                }`}
              >
                <span className="text-xs uppercase tracking-wider mb-1">{d.day}</span>
                <span className="text-lg font-semibold">{d.num}</span>
              </button>
            ))}
          </div>

          {/* TIMELINE JADWAL */}
          <div className="space-y-6 relative before:absolute before:inset-0 before:right-auto before:left-32 before:w-[2px] before:bg-slate-800 before:border-dashed">
            {schedules.length === 0 ? (
              <div className="text-center py-12 text-slate-500 pl-32">Belum ada kegiatan. Ketik rencana bebasmu ke AI Sekretaris!</div>
            ) : (
              schedules.map((item) => {
                const style = getCardStyle(item);
                return (
                  <div key={item.id} className="flex gap-8 items-start relative group">
                    <div className="w-24 text-right pt-2 flex flex-col justify-center">
                      <span className="text-sm font-medium text-slate-400 flex items-center justify-end gap-1.5">
                        <Clock className="w-3.5 h-3.5" />
                        {item.start_time.substring(0, 5)}
                      </span>
                    </div>
                    <div className="w-4 h-4 rounded-full bg-[#0f172a] border-4 border-slate-700 z-10 mt-3 group-hover:border-emerald-400 transition" />
                    
                    <div className={`flex-1 p-5 rounded-2xl shadow-md flex justify-between items-center transition ${style.bg}`}>
                      <div>
                        <div className="flex items-center gap-2 mb-2">
                          <span className={`text-[10px] px-2.5 py-0.5 rounded-full font-bold uppercase tracking-wider ${style.badge}`}>
                            {item.is_rest_time ? 'REST' : item.status}
                          </span>
                          {item.group_key && !item.is_rest_time && (
                            <span className="text-[10px] bg-blue-600/20 text-blue-800 px-2 py-0.5 rounded-full font-semibold flex items-center gap-0.5">
                              <Sparkles className="w-3 h-3" /> 7-Days Routine
                            </span>
                          )}
                        </div>
                        <h3 className="text-lg font-bold tracking-tight">{item.title}</h3>
                        <p className="text-sm opacity-80 mt-0.5">Waktu: {item.start_time.substring(0, 5)} - {item.end_time.substring(0, 5)}</p>
                      </div>

                      <button 
                        onClick={() => handleDelete(item.id, !!item.group_key)}
                        className="p-2.5 rounded-xl text-slate-500 hover:text-red-500 hover:bg-red-500/10 transition"
                      >
                        <Trash2 className="w-5 h-5" />
                      </button>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>
      </main>

      {/* MODAL POP-UP DENGAN BUTTON LOADING */}
      {isModalOpen && (
        <div className="fixed inset-0 bg-slate-950/80 backdrop-blur-md flex items-center justify-center z-50 p-4">
          <div className="bg-[#1e293b] border border-slate-800 p-6 rounded-2xl w-full max-w-md relative shadow-2xl">
            
            <button 
              onClick={() => !isLoading && setIsModalOpen(false)} 
              className={`absolute top-4 right-4 p-1.5 rounded-lg text-slate-400 hover:text-white transition ${isLoading ? 'opacity-30 cursor-not-allowed' : 'hover:bg-red-500/20'}`}
              disabled={isLoading}
            >
              <X className="w-5 h-5" />
            </button>
            
            <h3 className="text-xl font-bold text-white mb-1 flex items-center gap-2">
              ✨ Asisten AI Sekretaris
            </h3>
            <p className="text-xs text-slate-400 mb-4">
              AI akan menyusun variasi kegiatan harian secara efisien dari jam 04:00 sampai 23:30.
            </p>
            
            <form onSubmit={handleSubmitSchedule} className="space-y-4">
              <div>
                <label className="block text-sm font-medium text-slate-300 mb-2">
                  Apa agenda atau rencana kegiatanmu?
                </label>
                <textarea 
                  rows="4"
                  value={promptText}
                  onChange={(e) => setPromptText(e.target.value)}
                  disabled={isLoading}
                  placeholder="Contoh: Aku mau rutin olahraga bangun pagi 15 menit, lalu tambahkan jadwal mengembangkan game menggunakan godot engine."
                  className="w-full bg-[#0f172a] border border-slate-700 rounded-xl px-4 py-3 text-slate-200 focus:outline-none focus:border-emerald-500 text-sm resize-none disabled:opacity-50"
                />
              </div>
              
              {/* BUTTON PENCEGAH DOUBLE CLICK */}
              <button 
                type="submit" 
                disabled={isLoading}
                className="w-full bg-emerald-500 hover:bg-emerald-600 text-slate-950 font-bold py-3 px-4 rounded-xl transition shadow-lg flex items-center justify-center gap-2 disabled:bg-slate-700 disabled:text-slate-400 disabled:cursor-not-allowed"
              >
                {isLoading ? (
                  <>
                    <Loader2 className="w-5 h-5 animate-spin" />
                    Menganalisis Rencana... (Mohon Tunggu)
                  </>
                ) : (
                  "Suruh AI Atur Jadwal 7 Hari"
                )}
              </button>
            </form>
          </div>
        </div>
      )}

    </div>
  );
}