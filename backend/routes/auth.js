const express = require('express');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const supabase = require('../config/supabase');
const { sendOTP } = require('../config/email');

const router = express.Router();

function generateOTP() {
  return Math.floor(100000 + Math.random() * 900000).toString();
}

router.post('/signup', async (req, res) => {
  try {
    const { fullName, username, email, phone, password } = req.body;
    if (!fullName || !username || !email || !phone || !password) {
      return res.status(400).json({ error: 'All fields are required' });
    }
    if (password.length < 6) {
      return res.status(400).json({ error: 'Password must be at least 6 characters' });
    }

    const { data: byEmail } = await supabase.from('users').select('id').eq('email', email).maybeSingle();
    if (byEmail) return res.status(400).json({ error: 'Email already registered' });

    const { data: byUser } = await supabase.from('users').select('id').eq('username', username).maybeSingle();
    if (byUser) return res.status(400).json({ error: 'Username already taken' });

    const { data: byPhone } = await supabase.from('users').select('id').eq('phone', phone).maybeSingle();
    if (byPhone) return res.status(400).json({ error: 'Phone number already registered' });

    const passwordHash = await bcrypt.hash(password, 12);
    const { data: user, error } = await supabase
      .from('users')
      .insert([{
        full_name: fullName.trim(),
        username: username.trim().toLowerCase(),
        email: email.trim().toLowerCase(),
        phone: phone.trim(),
        password_hash: passwordHash,
        is_verified: false
      }])
      .select('id, full_name, username, email, phone')
      .single();

    if (error) {
      console.error('Supabase insert error:', error);
      return res.status(500).json({ error: error.message || 'Failed to create account. Run schema.sql in Supabase.' });
    }

    const otp = generateOTP();
    const expiresAt = new Date(Date.now() + 10 * 60 * 1000).toISOString();

    await supabase.from('otp_codes').delete().eq('email', email.trim().toLowerCase());
    await supabase.from('otp_codes').insert([{ email: email.trim().toLowerCase(), otp, expires_at: expiresAt }]);

    try {
      await sendOTP(email.trim().toLowerCase(), otp);
    } catch (mailErr) {
      console.error('Email error:', mailErr);
      return res.status(500).json({ error: 'Account created but OTP email failed. Check Gmail settings.' });
    }

    res.json({
      success: true,
      message: 'OTP sent to your email',
      userId: user.id,
      email: user.email,
      phone: user.phone
    });
  } catch (err) {
    console.error('Signup error:', err);
    res.status(500).json({ error: 'Signup failed. Please try again.' });
  }
});

router.post('/verify-otp', async (req, res) => {
  try {
    const { email, otp } = req.body;
    if (!email || !otp) return res.status(400).json({ error: 'Email and OTP required' });

    const { data: otpRecord } = await supabase
      .from('otp_codes')
      .select('*')
      .eq('email', email.trim().toLowerCase())
      .eq('otp', String(otp).trim())
      .maybeSingle();

    if (!otpRecord) return res.status(400).json({ error: 'Invalid OTP' });
    if (new Date(otpRecord.expires_at) < new Date()) {
      return res.status(400).json({ error: 'OTP expired. Click Resend OTP.' });
    }

    await supabase.from('users').update({ is_verified: true }).eq('email', email.trim().toLowerCase());
    await supabase.from('otp_codes').delete().eq('email', email.trim().toLowerCase());

    const { data: user } = await supabase
      .from('users')
      .select('id, full_name, username, email, phone, avatar_url')
      .eq('email', email.trim().toLowerCase())
      .single();

    const token = jwt.sign(
      { id: user.id, email: user.email, username: user.username },
      process.env.JWT_SECRET,
      { expiresIn: '30d' }
    );

    res.json({
      success: true,
      message: 'Email verified successfully',
      token,
      user,
      hexaNumber: user.phone
    });
  } catch (err) {
    console.error('Verify OTP error:', err);
    res.status(500).json({ error: 'Verification failed' });
  }
});

router.post('/resend-otp', async (req, res) => {
  try {
    const { email } = req.body;
    const { data: user } = await supabase.from('users').select('id').eq('email', email.trim().toLowerCase()).maybeSingle();
    if (!user) return res.status(404).json({ error: 'User not found' });

    const otp = generateOTP();
    const expiresAt = new Date(Date.now() + 10 * 60 * 1000).toISOString();
    await supabase.from('otp_codes').delete().eq('email', email.trim().toLowerCase());
    await supabase.from('otp_codes').insert([{ email: email.trim().toLowerCase(), otp, expires_at: expiresAt }]);
    await sendOTP(email.trim().toLowerCase(), otp);

    res.json({ success: true, message: 'OTP resent to your email' });
  } catch (err) {
    console.error('Resend OTP error:', err);
    res.status(500).json({ error: 'Failed to resend OTP' });
  }
});

router.post('/login', async (req, res) => {
  try {
    const { login, password } = req.body;
    if (!login || !password) return res.status(400).json({ error: 'Login and password required' });

    const loginVal = login.trim().toLowerCase();
    const loginPhone = login.trim();

    let user = null;

    const { data: byEmail } = await supabase.from('users').select('*').eq('email', loginVal).maybeSingle();
    if (byEmail) user = byEmail;

    if (!user) {
      const { data: byUser } = await supabase.from('users').select('*').eq('username', loginVal).maybeSingle();
      if (byUser) user = byUser;
    }

    if (!user) {
      const { data: byPhone } = await supabase.from('users').select('*').eq('phone', loginPhone).maybeSingle();
      if (byPhone) user = byPhone;
    }

    if (!user) return res.status(401).json({ error: 'Invalid credentials' });
    if (!user.is_verified) return res.status(401).json({ error: 'Please verify your email first. Check OTP.' });

    const valid = await bcrypt.compare(password, user.password_hash);
    if (!valid) return res.status(401).json({ error: 'Invalid credentials' });

    const token = jwt.sign(
      { id: user.id, email: user.email, username: user.username },
      process.env.JWT_SECRET,
      { expiresIn: '30d' }
    );

    res.json({
      success: true,
      token,
      user: {
        id: user.id,
        full_name: user.full_name,
        username: user.username,
        email: user.email,
        phone: user.phone,
        avatar_url: user.avatar_url
      }
    });
  } catch (err) {
    console.error('Login error:', err);
    res.status(500).json({ error: 'Login failed' });
  }
});

module.exports = router;
