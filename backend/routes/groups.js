const express = require('express');
const supabase = require('../config/supabase');
const auth = require('../middleware/auth');

const router = express.Router();

router.post('/', auth, async (req, res) => {
  const { name, memberIds } = req.body;
  if (!name || !memberIds || memberIds.length === 0) {
    return res.status(400).json({ error: 'Group name and members required' });
  }

  const { data: group, error } = await supabase
    .from('groups')
    .insert([{ name, created_by: req.user.id }])
    .select('*')
    .single();

  if (error) return res.status(500).json({ error: error.message });

  const members = [{ group_id: group.id, user_id: req.user.id }];
  memberIds.forEach(id => {
    if (id !== req.user.id) members.push({ group_id: group.id, user_id: id });
  });

  await supabase.from('group_members').insert(members);

  const { data: fullGroup } = await supabase
    .from('groups')
    .select('*, members:group_members(user_id, users(id, full_name, avatar_url, phone))')
    .eq('id', group.id)
    .single();

  res.json(fullGroup);
});

router.get('/:id/members', auth, async (req, res) => {
  const { data } = await supabase
    .from('group_members')
    .select('users(id, full_name, username, phone, avatar_url, is_online)')
    .eq('group_id', req.params.id);
  res.json((data || []).map(d => d.users));
});

router.get('/mine', auth, async (req, res) => {
  const { data } = await supabase
    .from('group_members')
    .select('groups(*)')
    .eq('user_id', req.user.id);
  res.json((data || []).map(d => d.groups));
});

module.exports = router;
