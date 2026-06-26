const express = require('express');
const supabase = require('../config/supabase');
const auth = require('../middleware/auth');

const router = express.Router();

router.get('/conversations', auth, async (req, res) => {
  const userId = req.user.id;

  const { data: directMsgs } = await supabase
    .from('messages')
    .select('*, sender:users!messages_sender_id_fkey(id, full_name, avatar_url, is_online), receiver:users!messages_receiver_id_fkey(id, full_name, avatar_url, is_online)')
    .or(`sender_id.eq.${userId},receiver_id.eq.${userId}`)
    .is('group_id', null)
    .eq('deleted_for_everyone', false)
    .order('created_at', { ascending: false });

  const conversations = new Map();

  (directMsgs || []).forEach(msg => {
    if (msg.deleted_for && msg.deleted_for.includes(userId)) return;
    const partner = msg.sender_id === userId ? msg.receiver : msg.sender;
    if (!partner) return;
    if (!conversations.has(partner.id)) {
      conversations.set(partner.id, {
        type: 'direct',
        partner,
        lastMessage: msg,
        unread: msg.receiver_id === userId && msg.status !== 'seen' ? 1 : 0
      });
    }
  });

  const { data: memberships } = await supabase
    .from('group_members')
    .select('group_id, groups(id, name, avatar_url)')
    .eq('user_id', userId);

  for (const m of memberships || []) {
    const { data: lastMsg } = await supabase
      .from('messages')
      .select('*')
      .eq('group_id', m.group_id)
      .eq('deleted_for_everyone', false)
      .order('created_at', { ascending: false })
      .limit(1)
      .single();

    conversations.set(m.group_id, {
      type: 'group',
      group: m.groups,
      lastMessage: lastMsg,
      unread: 0
    });
  }

  res.json(Array.from(conversations.values()));
});

router.get('/:chatId', auth, async (req, res) => {
  const userId = req.user.id;
  const { chatId } = req.params;
  const { type } = req.query;

  let query = supabase
    .from('messages')
    .select('*, sender:users!messages_sender_id_fkey(id, full_name, avatar_url), reactions:message_reactions(*)')
    .eq('deleted_for_everyone', false)
    .order('created_at', { ascending: true });

  if (type === 'group') {
    query = query.eq('group_id', chatId);
  } else {
    query = query
      .is('group_id', null)
      .or(`and(sender_id.eq.${userId},receiver_id.eq.${chatId}),and(sender_id.eq.${chatId},receiver_id.eq.${userId})`);
  }

  const { data } = await query;
  const filtered = (data || []).filter(m => !m.deleted_for || !m.deleted_for.includes(userId));
  res.json(filtered);
});

router.post('/', auth, async (req, res) => {
  const { receiverId, groupId, content, messageType, fileUrl, fileName, replyTo } = req.body;

  const msg = {
    sender_id: req.user.id,
    content: content || '',
    message_type: messageType || 'text',
    file_url: fileUrl || '',
    file_name: fileName || '',
    reply_to: replyTo || null,
    status: 'sent'
  };

  if (groupId) msg.group_id = groupId;
  else msg.receiver_id = receiverId;

  const { data, error } = await supabase
    .from('messages')
    .insert([msg])
    .select('*, sender:users!messages_sender_id_fkey(id, full_name, avatar_url)')
    .single();

  if (error) return res.status(500).json({ error: error.message });
  res.json(data);
});

router.put('/:id', auth, async (req, res) => {
  const { content } = req.body;
  const { data } = await supabase
    .from('messages')
    .update({ content, is_edited: true, updated_at: new Date().toISOString() })
    .eq('id', req.params.id)
    .eq('sender_id', req.user.id)
    .select('*')
    .single();
  res.json(data);
});

router.delete('/:id', auth, async (req, res) => {
  const { forEveryone } = req.query;
  const userId = req.user.id;

  if (forEveryone === 'true') {
    await supabase
      .from('messages')
      .update({ deleted_for_everyone: true, content: 'This message was deleted' })
      .eq('id', req.params.id)
      .eq('sender_id', userId);
  } else {
    const { data: msg } = await supabase.from('messages').select('deleted_for').eq('id', req.params.id).single();
    const deletedFor = [...(msg?.deleted_for || []), userId];
    await supabase.from('messages').update({ deleted_for: deletedFor }).eq('id', req.params.id);
  }

  res.json({ success: true });
});

router.post('/:id/reaction', auth, async (req, res) => {
  const { emoji } = req.body;
  const { data: existing } = await supabase
    .from('message_reactions')
    .select('id')
    .eq('message_id', req.params.id)
    .eq('user_id', req.user.id)
    .eq('emoji', emoji)
    .single();

  if (existing) {
    await supabase.from('message_reactions').delete().eq('id', existing.id);
    return res.json({ removed: true });
  }

  const { data } = await supabase
    .from('message_reactions')
    .insert([{ message_id: req.params.id, user_id: req.user.id, emoji }])
    .select('*')
    .single();
  res.json(data);
});

router.put('/:id/status', auth, async (req, res) => {
  const { status } = req.body;
  await supabase.from('messages').update({ status }).eq('id', req.params.id);
  res.json({ success: true });
});

module.exports = router;
