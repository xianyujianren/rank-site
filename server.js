const express = require('express');
const cors = require('cors');
const jwt = require('jsonwebtoken');
const multer = require('multer');
const path = require('path');
const { v4: uuidv4 } = require('uuid');
const mysql = require('mysql2');

// 创建 promise 池
const pool = mysql.createPool({
    host: 'localhost',
    user: 'root',
    password: '227110',
    database: 'rank_site',
    waitForConnections: true,
    connectionLimit: 10,
    charset: 'utf8mb4'
}).promise();

const app = express();
const PORT = 3000;
const SECRET = 'your-jwt-secret-2024';

app.use(cors());
app.use(express.json());
app.use('/uploads', express.static('uploads'));
app.use(express.static('public'));

async function authMiddleware(req, res, next) {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
        return res.status(401).json({ error: '未登录' });
    }
    try {
        const decoded = jwt.verify(authHeader.split(' ')[1], SECRET);
        const [users] = await pool.execute('SELECT id FROM users WHERE id = ?', [decoded.id]);
        if (users.length === 0) {
            return res.status(401).json({ error: '用户不存在，请重新登录' });
        }
        req.user = decoded;
        next();
    } catch (err) {
        return res.status(401).json({ error: '登录已过期' });
    }
}

// 注册（明文）
app.post('/api/register', async (req, res) => {
    const { username, password } = req.body;
    if (!username || !password) return res.status(400).json({ error: '用户名和密码不能为空' });
    try {
        const [result] = await pool.execute(
            'INSERT INTO users (username, password) VALUES (?, ?)',
            [username, password]   // 直接存明文
        );
        const userId = result.insertId;
        const token = jwt.sign({ id: userId, username }, SECRET, { expiresIn: '7d' });
        res.json({ token, user: { id: userId, username } });
    } catch (err) {
        if (err.code === 'ER_DUP_ENTRY') return res.status(400).json({ error: '用户名已存在' });
        console.error(err);
        res.status(500).json({ error: '服务器错误' });
    }
});

// 登录（明文比较）
app.post('/api/login', async (req, res) => {
    const { username, password } = req.body;
    try {
        const [rows] = await pool.execute('SELECT * FROM users WHERE username = ?', [username]);
        const user = rows[0];
        if (!user) return res.status(400).json({ error: '用户名不存在' });
        if (user.password !== password) return res.status(400).json({ error: '密码错误' });
        const token = jwt.sign({ id: user.id, username: user.username }, SECRET, { expiresIn: '7d' });
        res.json({ token, user: { id: user.id, username: user.username } });
    } catch (err) {
        console.error(err);
        res.status(500).json({ error: '服务器错误' });
    }
});

const storage = multer.diskStorage({
    destination: 'uploads/',
    filename: (req, file, cb) => cb(null, uuidv4() + path.extname(file.originalname))
});
const upload = multer({ storage, limits: { fileSize: 5 * 1024 * 1024 } });

app.post('/api/images', authMiddleware, upload.single('image'), async (req, res) => {
    const { title, description } = req.body;
    if (!title || !req.file) return res.status(400).json({ error: '标题和图片不能为空' });
    const image_url = '/uploads/' + req.file.filename;
    try {
        const [result] = await pool.execute(
            'INSERT INTO images (user_id, title, description, image_url) VALUES (?, ?, ?, ?)',
            [req.user.id, title, description, image_url]
        );
        res.json({ id: result.insertId });
    } catch (err) {
        console.error(err);
        res.status(500).json({ error: '服务器错误' });
    }
});

app.get('/api/images/random', async (req, res) => {
    try {
        const [countResult] = await pool.query('SELECT COUNT(*) AS total FROM images');
        const total = countResult[0].total;
        if (total === 0) return res.status(404).json({ error: '没有图片' });
        const randomOffset = Math.floor(Math.random() * total);
        const [rows] = await pool.query(
            `SELECT i.*, u.username 
             FROM images i 
             JOIN users u ON i.user_id = u.id 
             LIMIT 1 OFFSET ?`, 
            [randomOffset]
        );
        res.json(rows[0]);
    } catch (err) {
        console.error(err);
        res.status(500).json({ error: '服务器错误' });
    }
});

app.get('/api/images/:id', authMiddleware, async (req, res) => {
    try {
        const [images] = await pool.execute(
            `SELECT i.*, u.username 
             FROM images i 
             JOIN users u ON i.user_id = u.id 
             WHERE i.id = ?`, 
            [req.params.id]
        );
        if (images.length === 0) return res.status(404).json({ error: '图片不存在' });
        const image = images[0];
        const [ratings] = await pool.execute('SELECT score FROM ratings WHERE user_id = ? AND image_id = ?', [req.user.id, image.id]);
        image.my_score = ratings.length > 0 ? ratings[0].score : null;
        res.json(image);
    } catch (err) {
        console.error(err);
        res.status(500).json({ error: '服务器错误' });
    }
});

app.get('/api/me/images', authMiddleware, async (req, res) => {
    try {
        const [rows] = await pool.execute('SELECT * FROM images WHERE user_id = ? ORDER BY created_at DESC', [req.user.id]);
        res.json(rows);
    } catch (err) {
        console.error(err);
        res.status(500).json({ error: '服务器错误' });
    }
});

app.delete('/api/images/:id', authMiddleware, async (req, res) => {
    try {
        const [images] = await pool.execute('SELECT * FROM images WHERE id = ? AND user_id = ?', [req.params.id, req.user.id]);
        if (images.length === 0) return res.status(404).json({ error: '无权删除' });
        await pool.execute('DELETE FROM images WHERE id = ?', [req.params.id]);
        res.json({ success: true });
    } catch (err) {
        console.error(err);
        res.status(500).json({ error: '服务器错误' });
    }
});

app.post('/api/images/:id/rate', authMiddleware, async (req, res) => {
    const imageId = req.params.id;
    const { score } = req.body;
    if (!score || score < 1 || score > 5) return res.status(400).json({ error: '评分范围1-5' });
    const conn = await pool.getConnection();
    try {
        const [images] = await conn.execute('SELECT * FROM images WHERE id = ?', [imageId]);
        if (images.length === 0) { conn.release(); return res.status(404).json({ error: '图片不存在' }); }

        const [existing] = await conn.execute('SELECT * FROM ratings WHERE user_id = ? AND image_id = ?', [req.user.id, imageId]);
        if (existing.length > 0) {
            const oldScore = existing[0].score;
            const diff = score - oldScore;
            await conn.execute('UPDATE ratings SET score = ? WHERE id = ?', [score, existing[0].id]);
            await conn.execute('UPDATE images SET total_score = total_score + ? WHERE id = ?', [diff, imageId]);
        } else {
            await conn.execute('INSERT INTO ratings (user_id, image_id, score) VALUES (?, ?, ?)', [req.user.id, imageId, score]);
            await conn.execute('UPDATE images SET total_score = total_score + ?, rating_count = rating_count + 1 WHERE id = ?', [score, imageId]);
        }
        conn.release();
        res.json({ success: true });
    } catch (err) {
        conn.release();
        console.error(err);
        if (err.code === 'ER_NO_REFERENCED_ROW_2') {
            return res.status(400).json({ error: '用户记录无效，请重新登录' });
        }
        res.status(500).json({ error: '操作失败' });
    }
});

app.post('/api/images/:id/comments', authMiddleware, async (req, res) => {
    const imageId = req.params.id;
    const { content } = req.body;
    if (!content) return res.status(400).json({ error: '评论不能为空' });
    try {
        const [images] = await pool.execute('SELECT * FROM images WHERE id = ?', [imageId]);
        if (images.length === 0) return res.status(404).json({ error: '图片不存在' });
        const [result] = await pool.execute('INSERT INTO comments (user_id, image_id, content) VALUES (?, ?, ?)', [req.user.id, imageId, content]);
        res.json({ id: result.insertId });
    } catch (err) {
        console.error(err);
        if (err.code === 'ER_NO_REFERENCED_ROW_2') {
            return res.status(400).json({ error: '用户记录无效，请重新登录' });
        }
        res.status(500).json({ error: '服务器错误' });
    }
});

app.get('/api/images/:id/comments', async (req, res) => {
    let currentUserId = null;
    const authHeader = req.headers.authorization;
    if (authHeader && authHeader.startsWith('Bearer ')) {
        try {
            const decoded = jwt.verify(authHeader.split(' ')[1], SECRET);
            currentUserId = decoded.id;
        } catch (err) { /* token无效则忽略 */ }
    }

    try {
        const [comments] = await pool.execute(
            `SELECT c.id, c.content, c.created_at, u.username,
                    r.score AS user_score,
                    (SELECT COUNT(*) FROM comment_likes WHERE comment_id = c.id) AS like_count
             FROM comments c
             JOIN users u ON c.user_id = u.id
             LEFT JOIN ratings r ON r.user_id = c.user_id AND r.image_id = c.image_id
             WHERE c.image_id = ?
             ORDER BY c.created_at ASC`,
            [req.params.id]
        );

        if (currentUserId) {
            for (let comment of comments) {
                const [rows] = await pool.execute(
                    'SELECT 1 FROM comment_likes WHERE user_id = ? AND comment_id = ?',
                    [currentUserId, comment.id]
                );
                comment.liked_by_me = rows.length > 0;
            }
        } else {
            comments.forEach(c => c.liked_by_me = false);
        }

        res.json(comments);
    } catch (err) {
        console.error(err);
        res.status(500).json({ error: '服务器错误' });
    }
});

app.post('/api/comments/:id/like', authMiddleware, async (req, res) => {
    const commentId = req.params.id;
    try {
        await pool.execute('INSERT INTO comment_likes (user_id, comment_id) VALUES (?, ?)', [req.user.id, commentId]);
        res.json({ liked: true });
    } catch (err) {
        if (err.code === 'ER_DUP_ENTRY') {
            await pool.execute('DELETE FROM comment_likes WHERE user_id = ? AND comment_id = ?', [req.user.id, commentId]);
            res.json({ liked: false });
        } else if (err.code === 'ER_NO_REFERENCED_ROW_2') {
            res.status(400).json({ error: '点赞失败，用户或评论无效' });
        } else {
            console.error(err);
            res.status(500).json({ error: '操作失败' });
        }
    }
});

app.get('/api/rankings/images', async (req, res) => {
    try {
        const [rows] = await pool.query(`
            SELECT id, title, total_score, rating_count, image_url,
                   ROUND(total_score / rating_count, 2) AS avg_score
            FROM images
            WHERE rating_count > 0
            ORDER BY avg_score DESC
            LIMIT 100
        `);
        res.json(rows);
    } catch (err) {
        console.error(err);
        res.status(500).json({ error: '服务器错误' });
    }
});

app.get('/api/rankings/users', async (req, res) => {
    try {
        const [rows] = await pool.query(`
            SELECT u.id, u.username, SUM(i.total_score) AS total_score
            FROM users u
            JOIN images i ON u.id = i.user_id
            GROUP BY u.id
            ORDER BY total_score DESC
            LIMIT 100
        `);
        res.json(rows);
    } catch (err) {
        console.error(err);
        res.status(500).json({ error: '服务器错误' });
    }
});

app.listen(PORT, () => {
    console.log(`✅ 服务器已启动：http://localhost:${PORT}`);
});