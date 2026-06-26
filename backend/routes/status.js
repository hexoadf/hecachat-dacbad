const express = require('express');
const supabase = require('../config/supabase');
const auth = require('../middleware/auth');

const router = express.Router();

router.get('/', auth, async (req, res) => {
  const { data } = await supabase
    .from('statuses')
    .select('*, user:users(id, full_name, avatar_url)')
    .gt('expires_at', new Date().toISOString())
    .order('created_at', { ascending: false });

  const grouped = {};
  (data || []).forEach(s => {
    if (!grouped[s.user_id]) {
      grouped[s.user_id] = { user: s.user, statuses: [] };
    }
    grouped[s.user_id].statuses.push(s);
  });

  res.json(Object.values(grouped));
});

router.post('/', auth, async (req, res) => {
  const { content, mediaUrl, mediaType, backgroundColor } = req.body;
  const { data, error } = await supabase
    .from('statuses')
    .insert([{
      user_id: req.user.id,
      content: content || '',
      media_url: mediaUrl || '',
      media_type: mediaType || 'text',
      background_color: backgroundColor || '#0d3b4f'
    }])
    .select('*, user:users(id, full_name, avatar_url)')
    .single();

  if (error) return res.status(500).json({ error: error.message });
  res.json(data);
});

router.post('/:id/view', auth, async (req, res) => {
  const { data: status } = await supabase.from('statuses').select('views').eq('id', req.params.id).single();
  const views = [...(status?.views || [])];
  if (!views.includes(req.user.id)) views.push(req.user.id);
  await supabase.from('statuses').update({ views }).eq('id', req.params.id);
  res.json({ success: true });
});

router.get('/mine', auth, async (req, res) => {
  const { data } = await supabase
    .from('statuses')
    .select('*')
    .eq('user_id', req.user.id)
    .gt('expires_at', new Date().toISOString())
    .order('created_at', { ascending: false });
  res.json(data || []);
});

module.exports = router;
