const mysql = require('mysql2/promise');

const dbConfig = {
    host: 'localhost',
    user: 'root',
    password: '227110',
    database: 'rank_site',
    charset: 'utf8mb4'
};

const themes = [
    { type: '明星', names: ['刘德华','周杰伦','Taylor Swift','BTS','成龙','迪丽热巴'], desc: '娱乐人物' },
    { type: '电竞', names: ['Faker','Uzi','TheShy','s1mple','Zywoo','NiKo'], desc: '电竞选手' },
    { type: '风景', names: ['九寨沟','冰岛极光','马尔代夫','大峡谷','富士山','黄山'], desc: '自然风光' },
    { type: '美食', names: ['寿司','火锅','披萨','提拉米苏','北京烤鸭','法式甜点'], desc: '美食' },
    { type: '宠物', names: ['布偶猫','金毛犬','哈士奇','英短','柴犬','柯基'], desc: '可爱宠物' },
    { type: '科技', names: ['iPhone 15','PS5','特斯拉 Model 3','AirPods','Switch','MacBook Pro'], desc: '数码产品' },
    { type: '电影', names: ['星际穿越','肖申克的救赎','千与千寻','盗梦空间','阿凡达','泰坦尼克号'], desc: '经典电影' },
    { type: '建筑', names: ['埃菲尔铁塔','悉尼歌剧院','故宫','自由女神像','比萨斜塔','迪拜塔'], desc: '地标建筑' }
];

async function seed() {
    const connection = await mysql.createConnection(dbConfig);
    console.log('✅ 已连接');

    await connection.query('SET FOREIGN_KEY_CHECKS = 0');
    await connection.query('TRUNCATE TABLE comment_likes');
    await connection.query('TRUNCATE TABLE comments');
    await connection.query('TRUNCATE TABLE ratings');
    await connection.query('TRUNCATE TABLE images');
    await connection.query('TRUNCATE TABLE users');
    await connection.query('SET FOREIGN_KEY_CHECKS = 1');
    console.log('✅ 旧数据已清空，自增ID已重置');

    const userIds = [];
    for (let i = 1; i <= 20; i++) {
        const username = `user${i}`;
        const [result] = await connection.execute(
            'INSERT INTO users (username, password) VALUES (?, ?)',
            [username, '123456']           // 明文密码
        );
        userIds.push(result.insertId);
    }
    console.log('✅ 20个用户创建完成');

    const imageIds = [];
    for (let i = 0; i < 1000; i++) {
        const userId = userIds[i % 20];
        const theme = themes[i % themes.length];
        const itemName = theme.names[Math.floor(Math.random() * theme.names.length)];
        const title = `${itemName} (${theme.type})`;
        const description = `一张关于${itemName}的${theme.desc}图片，欢迎评分！`;
        const seed = i + 1000;
        const imageUrl = `https://picsum.photos/seed/${seed}/800/600`;

        const [result] = await connection.execute(
            'INSERT INTO images (user_id, title, description, image_url) VALUES (?, ?, ?, ?)',
            [userId, title, description, imageUrl]
        );
        imageIds.push(result.insertId);
        if ((i + 1) % 100 === 0) console.log(`已插入 ${i + 1} 张图片`);
    }
    console.log('✅ 1000张图片插入完成');

    const commentTexts = ['不错','好看','一般般','太棒了','很喜欢','还行吧','颜值高','有点普通','神图','绝绝子'];
    for (let i = 0; i < imageIds.length; i++) {
        const imageId = imageIds[i];
        const ratingCount = Math.floor(Math.random() * 5) + 1;
        for (let j = 0; j < ratingCount; j++) {
            const userId = userIds[Math.floor(Math.random() * 20)];
            const score = Math.floor(Math.random() * 5) + 1;
            try {
                await connection.execute(
                    'INSERT INTO ratings (user_id, image_id, score) VALUES (?, ?, ?)',
                    [userId, imageId, score]
                );
                await connection.execute(
                    'UPDATE images SET total_score = total_score + ?, rating_count = rating_count + 1 WHERE id = ?',
                    [score, imageId]
                );
            } catch (e) {
                if (e.code !== 'ER_DUP_ENTRY') console.error(e);
            }
        }
        const commentCount = Math.floor(Math.random() * 3);
        for (let j = 0; j < commentCount; j++) {
            const userId = userIds[Math.floor(Math.random() * 20)];
            const content = commentTexts[Math.floor(Math.random() * commentTexts.length)];
            await connection.execute(
                'INSERT INTO comments (user_id, image_id, content) VALUES (?, ?, ?)',
                [userId, imageId, content]
            );
        }
        if ((i + 1) % 200 === 0) console.log(`已处理 ${i + 1} 张图片的评分/评论`);
    }
    console.log('✅ 全部种子数据生成完毕！');
    await connection.end();
}

seed().catch(err => {
    console.error('❌ 失败:', err);
    process.exit(1);
});