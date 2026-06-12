const mysql = require('mysql2');

const pool = mysql.createPool({
    host: 'localhost',
    user: 'root',
    password: '227110',
    database: 'rank_site',
    waitForConnections: true,
    connectionLimit: 10,
    charset: 'utf8mb4'
}).promise();

module.exports = pool;