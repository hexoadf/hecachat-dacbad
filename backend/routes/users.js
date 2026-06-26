const express = require('express');
const supabase = require('../config/supabase');
const auth = require('../middleware/auth');

const router = express.Router();

router.get('/me', auth, async (req, res) => {
  const { data: user } = await supabase
    .from('users')
    .select('id, full_name, username, email, phone, avatar_url, is_online, last_seen')
    .eq('id', req.user.id)
    .single();
  res.json(user);
});

router.get('/search', auth, async (req, res) => {
  const { q } = req.query;
  if (!q) return res.json([]);

  const { data } = await supabase
    .from('users')
    .select('id, full_name, username, email, phone, avatar_url, is_online, last_seen')
    .or(`phone.ilike.%${q}%,username.ilike.%${q}%,full_name.ilike.%${q}%`)
    .neq('id', req.user.id)
    .limit(20);

  res.json(data || []);
});

router.get('/by-phone/:phone', auth, async (req, res) => {
  const { data: user } = await supabase
    .from('users')
    .select('id, full_name, username, email, phone, avatar_url, is_online, last_seen')
    .eq('phone', req.params.phone)
    .neq('id', req.user.id)
    .single();

  if (!user) return res.status(404).json({ error: 'User not found' });
  res.json(user);
});

router.get('/all', auth, async (req, res) => {
  const { data } = await supabase
    .from('users')
    .select('id, full_name, username, email, phone, avatar_url, is_online, last_seen')
    .neq('id', req.user.id)
    .order('full_name');
  res.json(data || []);
});

router.put('/avatar', auth, async (req, res) => {
  const { avatar_url } = req.body;
  const { data } = await supabase
    .from('users')
    .update({ avatar_url })
    .eq('id', req.user.id)
    .select('id, avatar_url')
    .single();
  res.json(data);
});

router.put('/profile', auth, async (req, res) => {
  const { full_name, username } = req.body;
  const updates = {};
  if (full_name) updates.full_name = full_name;
  if (username) updates.username = username;

  const { data, error } = await supabase
    .from('users')
    .update(updates)
    .eq('id', req.user.id)
    .select('id, full_name, username, email, phone, avatar_url')
    .single();

  if (error) return res.status(400).json({ error: error.message });
  res.json(data);
});

module.exports = router;
