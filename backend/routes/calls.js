const express = require('express');
const supabase = require('../config/supabase');
const auth = require('../middleware/auth');

const router = express.Router();

router.get('/', auth, async (req, res) => {
  const userId = req.user.id;
  const { data } = await supabase
    .from('call_history')
    .select('*, caller:users!call_history_caller_id_fkey(id, full_name, avatar_url, phone), receiver:users!call_history_receiver_id_fkey(id, full_name, avatar_url, phone)')
    .or(`caller_id.eq.${userId},receiver_id.eq.${userId}`)
    .order('started_at', { ascending: false })
    .limit(50);
  res.json(data || []);
});

router.post('/', auth, async (req, res) => {
  const { receiverId, callType, status, duration } = req.body;
  const { data } = await supabase
    .from('call_history')
    .insert([{
      caller_id: req.user.id,
      receiver_id: receiverId,
      call_type: callType || 'audio',
      status: status || 'completed',
      duration: duration || 0,
      ended_at: new Date().toISOString()
    }])
    .select('*')
    .single();
  res.json(data);
});

module.exports = router;
