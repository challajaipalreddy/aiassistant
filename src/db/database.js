const sqlite3 = require('sqlite3').verbose();
const path = require('path');
const fs = require('fs');

const DB_PATH = path.join(__dirname, '../../saas_data.sqlite');

const db = new sqlite3.Database(DB_PATH, (err) => {
  if (err) {
    console.error('Error connecting to SQLite database:', err.message);
  } else {
    console.log('Connected to SaaS SQLite database.');
  }
});

// Initialize Tables
db.serialize(() => {
  // Users Table
  db.run(`
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      email TEXT UNIQUE NOT NULL,
      password TEXT NOT NULL,
      createdAt DATETIME DEFAULT CURRENT_TIMESTAMP
    )
  `);

  // User Configs Table
  db.run(`
    CREATE TABLE IF NOT EXISTS user_configs (
      userId INTEGER PRIMARY KEY,
      awayMode INTEGER DEFAULT 0,
      awayMessage TEXT DEFAULT 'Jaipal is currently not available right now. Please leave a message!',
      greetingMode INTEGER DEFAULT 0,
      greetingKeywords TEXT DEFAULT 'hi,hello,hey,hii,hiii,good morning,good evening',
      greetingResponse TEXT DEFAULT 'Hello {name}',
      aiMode INTEGER DEFAULT 1,
      aiPersonaPrompt TEXT DEFAULT "You are Jaipal's personal AI Assistant on WhatsApp. CRITICAL RULE: You MUST detect and reply in the EXACT SAME language, script, and dialect as the sender's incoming message (English, Romanized Telugu 'ela unnav', Hinglish, etc.). Keep reply short (1-2 sentences).",
      geminiApiKey TEXT DEFAULT '',
      replyGroups INTEGER DEFAULT 0,
      FOREIGN KEY (userId) REFERENCES users (id) ON DELETE CASCADE
    )
  `);
});

// Helper Promise wrappers for database operations
const dbAsync = {
  run: (sql, params = []) => {
    return new Promise((resolve, reject) => {
      db.run(sql, params, function (err) {
        if (err) reject(err);
        else resolve({ lastID: this.lastID, changes: this.changes });
      });
    });
  },
  get: (sql, params = []) => {
    return new Promise((resolve, reject) => {
      db.get(sql, params, (err, row) => {
        if (err) reject(err);
        else resolve(row);
      });
    });
  },
  all: (sql, params = []) => {
    return new Promise((resolve, reject) => {
      db.all(sql, params, (err, rows) => {
        if (err) reject(err);
        else resolve(rows);
      });
    });
  }
};

module.exports = { db, dbAsync };
