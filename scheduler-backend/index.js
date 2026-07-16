const express = require('express');
const cors = require('cors');
const db = require('./db'); // Menggunakan file db.js yang kita bahas sebelumnya
require('dotenv').config();

const app = express();
app.use(cors());
app.use(express.json());

// ROUTE 1: Mengambil Jadwal berdasarkan Tanggal (Untuk UI Timeline Kamu)
app.get('/api/schedules', async (req, res) => {
    const { date, user_id } = req.query;
    try {
        const [rows] = await db.query(
            'SELECT * FROM schedules WHERE user_id = ? AND date = ? ORDER BY start_time ASC',
            [user_id, date]
        );
        res.json({ success: true, data: rows });
    } catch (error) {
        res.status(500).json({ success: false, message: error.message });
    }
});

// ROUTE 2: ALGORITMA PENJADWALAN OTOMATIS
app.post('/api/schedules/auto-generate', async (req, res) => {
    const { user_id, category_id, date, prefered_start_time } = req.body;

    try {
        // 1. Ambil salah satu sub-kegiatan secara acak dari kategori yang dipilih
        const [subActivities] = await db.query(
            'SELECT * FROM sub_activities WHERE category_id = ? ORDER BY RAND() LIMIT 1',
            [category_id]
        );

        if (subActivities.length === 0) {
            return res.status(400).json({ success: false, message: "Belum ada sub-kegiatan di kategori ini!" });
        }

        const selectedActivity = subActivities[0];
        const duration = selectedActivity.duration_minutes;

        // 2. Tentukan jam mulai awal. Jika ada bentrokan, cari slot kosong berikutnya
        let startTime = prefered_start_time;
        let isSlotConflict = true;
        let calculatedEndTime = "";

        while (isSlotConflict) {
            // Hitung jam selesai berdasarkan durasi kegiatan
            const [timeResult] = await db.query(
                'SELECT ADDTIME(?, SEC_TO_TIME(? * 60)) AS end_time',
                [startTime, duration]
            );
            calculatedEndTime = timeResult[0].end_time;

            // Cek di database apakah jam tersebut sudah terisi kegiatan lain
            const [conflicts] = await db.query(
                `SELECT * FROM schedules 
                 WHERE user_id = ? AND date = ? 
                 AND ((start_time <= ? AND end_time > ?) OR (start_time < ? AND end_time >= ?))`,
                [user_id, date, startTime, startTime, calculatedEndTime, calculatedEndTime]
            );

            if (conflicts.length === 0) {
                isSlotConflict = false; // Slot aman, tidak bentrok!
            } else {
                // Jika bentrok, geser jam mulai ke jam selesai dari kegiatan yang menabrak tadi
                startTime = conflicts[0].end_time;
            }
        }

        // 3. Simpan Kegiatan Utama ke Database
        await db.query(
            `INSERT INTO schedules (user_id, title, category_id, date, start_time, end_time, is_rest_time, status) 
             VALUES (?, ?, ?, ?, ?, ?, FALSE, 'Pending')`,
            [user_id, selectedActivity.activity_name, category_id, date, startTime, calculatedEndTime]
        );

        // 4. OTOMATISASI ISTIRAHAT: Tambahkan 15 menit istirahat setelah kegiatan selesai
        const restStartTime = calculatedEndTime;
        const [restTimeResult] = await db.query(
            'SELECT ADDTIME(?, SEC_TO_TIME(15 * 60)) AS rest_end_time',
            [restStartTime]
        );
        const restEndTime = restTimeResult[0].rest_end_time;

        await db.query(
            `INSERT INTO schedules (user_id, title, category_id, date, start_time, end_time, is_rest_time, status) 
             VALUES (?, 'Istirahat', NULL, ?, ?, ?, TRUE, 'Completed')`,
            [user_id, date, restStartTime, restEndTime]
        );

        res.json({
            success: true,
            message: "Jadwal dan waktu istirahat berhasil dibuat secara otomatis!",
            detail: {
                kegiatan: selectedActivity.activity_name,
                mulai: startTime,
                selesai: calculatedEndTime,
                istirahat_sampai: restEndTime
            }
        });

    } catch (error) {
        res.status(500).json({ success: false, message: error.message });
    }
});

const { GoogleGenAI } = require('@google/genai');
const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });

// const { GoogleGenAI } = require('@google/genai');
// const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });

// ROUTE 1: MENGAMBIL JADWAL
app.get('/api/schedules', async (req, res) => {
    const { date, user_id } = req.query;
    try {
        const [rows] = await db.query(
            'SELECT * FROM schedules WHERE user_id = ? AND date = ? ORDER BY start_time ASC',
            [user_id, date]
        );
        res.json({ success: true, data: rows });
    } catch (error) {
        res.status(500).json({ success: false, message: error.message });
    }
});

// UPDATE ROUTE 2: AI GENERATE UNTUK 7 HARI KE DEPAN
app.post('/api/schedules/ai-generate', async (req, res) => {
    const { user_id, prompt_text, current_date } = req.body;

    if (!prompt_text) {
        return res.status(400).json({ success: false, message: "Prompt tidak boleh kosong!" });
    }

    try {
        const groupKey = 'group_' + Date.now();

        // HITUNG HARI KE-7: Tambahkan 6 hari dari tanggal awal
        const [dateCalc] = await db.query('SELECT DATE_ADD(?, INTERVAL 6 DAY) AS end_date', [current_date]);
        const routineEndDate = dateCalc[0].end_date;

        const systemInstruction = `
            Kamu adalah AI Sekretaris Pribadi yang cerdas. User memintamu menjadwalkan suatu kegiatan.
            Tugasmu adalah membuatkan jadwal untuk 7 HARI KE DEPAN dimulai dari tanggal awal: ${current_date}.
            
            ATURAN WAKTU DAN RENTANG JADWAL (WAJIB DIIKUTI):
            1. Kamu harus menyusun jadwal aktivitas harian dari pukul 04:00 pagi sampai pukul 23:30 malam di setiap harinya (Total 7 hari berturut-turut).
            2. Jika user tidak menentukan jam, tentukan jam yang paling logis dan efisien.
            3. Berikan variasi nama kegiatan spesifik di setiap harinya agar tidak bosan namun tetap satu esensi (Contoh: Hari 1 Meditasi, Hari 2 Jogging, dst).
            4. Selipkan jadwal 'Istirahat' (durasi 15-45 menit) tepat setelah kegiatan selesai.
            5. Respon HARUS HANYA berupa JSON array murni tanpa markdown (\`\`\`json):
            [
              {"title": "Nama Aktivitas", "date": "YYYY-MM-DD", "start_time": "HH:MM:00", "end_time": "HH:MM:00", "is_rest_time": false}
            ]
        `;

        const response = await ai.models.generateContent({
            model: 'gemini-3.5-flash',
            contents: `Permintaan User: "${prompt_text}"`,
            config: {
                systemInstruction: systemInstruction,
                responseMimeType: "application/json"
            }
        });

        const generatedSchedules = JSON.parse(response.text);

        for (const item of generatedSchedules) {
            await db.query(
                `INSERT INTO schedules (user_id, title, date, start_time, end_time, is_rest_time, group_key, routine_end_date, status) 
                 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
                [user_id, item.title, item.date, item.start_time, item.end_time, item.is_rest_time, groupKey, routineEndDate, item.is_rest_time ? 'Completed' : 'Pending']
            );
        }

        res.json({ success: true, message: "AI Berhasil menjadwalkan rutinitas optimal untuk 7 hari ke depan!", group_key: groupKey });

    } catch (error) {
        res.status(500).json({ success: false, message: error.message });
    }
});
// REVISI ROUTE HAPUS DI BACKEND (index.js)
app.delete('/api/schedules/:id', async (req, res) => {
    const { id } = req.params;
    const { delete_all_group } = req.query;

    try {
        if (delete_all_group === 'true') {
            // Ambil data kegiatan yang mau dihapus untuk tahu group_key dan substring judulnya
            const [item] = await db.query('SELECT title, group_key FROM schedules WHERE id = ?', [id]);
            
            if (item.length > 0 && item[0].group_key) {
                const currentTitle = item[0].title;
                const groupKey = item[0].group_key;

                // Ekstrak kata kunci utama dari judul (misal: "Bangun Pagi" dari "Bangun Pagi & Meditasi")
                // Kita ambil 10 karakter pertama agar fleksibel mencakup variasi judul dari AI
                const keyword = currentTitle.substring(0, 10) + '%';

                // Hapus HANYA kegiatan dalam group tersebut yang memiliki kemiripan nama awal
                // Dan hapus juga waktu 'Istirahat' yang menempel tepat setelah jam kegiatan tersebut (opsional, atau biarkan)
                await db.query(
                    'DELETE FROM schedules WHERE group_key = ? AND title LIKE ?', 
                    [groupKey, keyword]
                );
                
                return res.json({ success: true, message: "Rangkaian kegiatan sejenis untuk 7 hari berhasil dihapus!" });
            }
        }
        
        // Hapus satu kegiatan ini saja
        await db.query('DELETE FROM schedules WHERE id = ?', [id]);
        res.json({ success: true, message: "Jadwal berhasil dihapus!" });
    } catch (error) {
        res.status(500).json({ success: false, message: error.message });
    }
});

const PORT = process.env.PORT || 5000;
app.listen(PORT, () => console.log(`Server berjalan di port ${PORT}`));