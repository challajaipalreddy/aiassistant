const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const { dbAsync } = require('../db/database');
const { JWT_SECRET } = require('../middleware/auth');

class AuthController {
  async register(req, res) {
    const { name, email, password, geminiApiKey } = req.body;

    if (!name || !email || !password) {
      return res.status(400).json({ success: false, message: 'Name, email, and password are required.' });
    }

    try {
      // Check if user already exists
      const existingUser = await dbAsync.get('SELECT id FROM users WHERE email = ?', [email.toLowerCase().trim()]);
      if (existingUser) {
        return res.status(400).json({ success: false, message: 'User with this email already exists.' });
      }

      // Hash password
      const hashedPassword = await bcrypt.hash(password, 10);

      // Insert User
      const result = await dbAsync.run(
        'INSERT INTO users (name, email, password) VALUES (?, ?, ?)',
        [name.trim(), email.toLowerCase().trim(), hashedPassword]
      );

      const userId = result.lastID;

      // Create Default Config for user
      await dbAsync.run(
        `INSERT INTO user_configs (userId, geminiApiKey) VALUES (?, ?)`,
        [userId, (geminiApiKey || '').trim()]
      );

      // Generate Token
      const token = jwt.sign({ id: userId, name: name.trim(), email: email.toLowerCase().trim() }, JWT_SECRET, { expiresIn: '7d' });

      res.json({
        success: true,
        message: 'Account registered successfully!',
        token,
        user: { id: userId, name: name.trim(), email: email.toLowerCase().trim() }
      });
    } catch (err) {
      console.error('Registration Error:', err.message);
      res.status(500).json({ success: false, message: 'Server error during registration.' });
    }
  }

  async login(req, res) {
    const { email, password } = req.body;

    if (!email || !password) {
      return res.status(400).json({ success: false, message: 'Email and password are required.' });
    }

    try {
      const user = await dbAsync.get('SELECT * FROM users WHERE email = ?', [email.toLowerCase().trim()]);
      if (!user) {
        return res.status(400).json({ success: false, message: 'Invalid email or password.' });
      }

      const isMatch = await bcrypt.compare(password, user.password);
      if (!isMatch) {
        return res.status(400).json({ success: false, message: 'Invalid email or password.' });
      }

      const token = jwt.sign({ id: user.id, name: user.name, email: user.email }, JWT_SECRET, { expiresIn: '7d' });

      res.json({
        success: true,
        message: 'Logged in successfully!',
        token,
        user: { id: user.id, name: user.name, email: user.email }
      });
    } catch (err) {
      console.error('Login Error:', err.message);
      res.status(500).json({ success: false, message: 'Server error during login.' });
    }
  }

  async getProfile(req, res) {
    try {
      const user = await dbAsync.get('SELECT id, name, email, createdAt FROM users WHERE id = ?', [req.user.id]);
      if (!user) {
        return res.status(404).json({ success: false, message: 'User not found.' });
      }
      res.json({ success: true, user });
    } catch (err) {
      res.status(500).json({ success: false, message: 'Error fetching profile.' });
    }
  }
}

module.exports = new AuthController();
