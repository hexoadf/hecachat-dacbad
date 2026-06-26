const supabase = require('../config/supabase');

const onlineUsers = new Map();

function initSocket(io) {
  io.on('connection', (socket) => {
    let currentUserId = null;

    socket.on('authenticate', async (token) => {
      try {
        const jwt = require('jsonwebtoken');
        const decoded = jwt.verify(token, process.env.JWT_SECRET);
        currentUserId = decoded.id;
        onlineUsers.set(currentUserId, socket.id);
        socket.join(currentUserId);

        await supabase.from('users').update({ is_online: true, last_seen: new Date().toISOString() }).eq('id', currentUserId);
        io.emit('user_online', { userId: currentUserId });
      } catch {
        socket.emit('auth_error', { error: 'Invalid token' });
      }
    });

    socket.on('send_message', async (data) => {
      if (!currentUserId) return;
      const { receiverId, groupId, content, messageType, fileUrl, fileName, replyTo, tempId } = data;

      const msg = {
        sender_id: currentUserId,
        content: content || '',
        message_type: messageType || 'text',
        file_url: fileUrl || '',
        file_name: fileName || '',
        reply_to: replyTo || null,
        status: 'sent'
      };
      if (groupId) msg.group_id = groupId;
      else msg.receiver_id = receiverId;

      const { data: saved, error } = await supabase
        .from('messages')
        .insert([msg])
        .select('*, sender:users!messages_sender_id_fkey(id, full_name, avatar_url)')
        .single();

      if (error) return socket.emit('message_error', { tempId, error: error.message });

      const payload = { ...saved, tempId };

      if (groupId) {
        const { data: members } = await supabase.from('group_members').select('user_id').eq('group_id', groupId);
        (members || []).forEach(m => {
          const sid = onlineUsers.get(m.user_id);
          if (sid) {
            io.to(sid).emit('new_message', payload);
            if (m.user_id !== currentUserId) {
              supabase.from('messages').update({ status: 'delivered' }).eq('id', saved.id);
            }
          }
        });
      } else {
        socket.emit('new_message', payload);
        const receiverSocket = onlineUsers.get(receiverId);
        if (receiverSocket) {
          io.to(receiverSocket).emit('new_message', payload);
          await supabase.from('messages').update({ status: 'delivered' }).eq('id', saved.id);
          payload.status = 'delivered';
          socket.emit('message_status', { messageId: saved.id, status: 'delivered' });
        }
      }
    });

    socket.on('message_seen', async ({ messageIds, chatId, type }) => {
      if (!currentUserId || !messageIds) return;
      for (const id of messageIds) {
        await supabase.from('messages').update({ status: 'seen' }).eq('id', id);
      }
      if (type === 'group') {
        const { data: members } = await supabase.from('group_members').select('user_id').eq('group_id', chatId);
        (members || []).forEach(m => {
          const sid = onlineUsers.get(m.user_id);
          if (sid) io.to(sid).emit('messages_seen', { messageIds, seenBy: currentUserId });
        });
      } else {
        const sid = onlineUsers.get(chatId);
        if (sid) io.to(sid).emit('messages_seen', { messageIds, seenBy: currentUserId });
      }
    });

    socket.on('typing', ({ chatId, isTyping }) => {
      if (!currentUserId) return;
      const sid = onlineUsers.get(chatId);
      if (sid) io.to(sid).emit('user_typing', { userId: currentUserId, isTyping });
    });

    socket.on('message_edited', async ({ messageId, content }) => {
      const { data } = await supabase
        .from('messages')
        .update({ content, is_edited: true, updated_at: new Date().toISOString() })
        .eq('id', messageId)
        .select('*')
        .single();
      io.emit('message_updated', data);
    });

    socket.on('message_deleted', async ({ messageId, forEveryone, receiverId, groupId }) => {
      if (forEveryone) {
        await supabase.from('messages').update({ deleted_for_everyone: true, content: 'This message was deleted' }).eq('id', messageId);
      }
      if (groupId) {
        const { data: members } = await supabase.from('group_members').select('user_id').eq('group_id', groupId);
        (members || []).forEach(m => {
          const sid = onlineUsers.get(m.user_id);
          if (sid) io.to(sid).emit('message_removed', { messageId, forEveryone });
        });
      } else {
        const sid = onlineUsers.get(receiverId);
        if (sid) io.to(sid).emit('message_removed', { messageId, forEveryone });
        socket.emit('message_removed', { messageId, forEveryone });
      }
    });

    socket.on('reaction', async ({ messageId, emoji, receiverId, groupId }) => {
      const { data: existing } = await supabase
        .from('message_reactions')
        .select('id')
        .eq('message_id', messageId)
        .eq('user_id', currentUserId)
        .eq('emoji', emoji)
        .single();

      let reaction;
      if (existing) {
        await supabase.from('message_reactions').delete().eq('id', existing.id);
        reaction = { messageId, emoji, userId: currentUserId, removed: true };
      } else {
        const { data } = await supabase
          .from('message_reactions')
          .insert([{ message_id: messageId, user_id: currentUserId, emoji }])
          .select('*')
          .single();
        reaction = { ...data, messageId };
      }

      const emitTo = (uid) => {
        const sid = onlineUsers.get(uid);
        if (sid) io.to(sid).emit('reaction_update', reaction);
      };

      emitTo(currentUserId);
      if (receiverId) emitTo(receiverId);
      if (groupId) {
        const { data: members } = await supabase.from('group_members').select('user_id').eq('group_id', groupId);
        (members || []).forEach(m => emitTo(m.user_id));
      }
    });

    // WebRTC Signaling
    socket.on('call_user', ({ receiverId, callType, callerInfo }) => {
      const sid = onlineUsers.get(receiverId);
      if (sid) {
        io.to(sid).emit('incoming_call', {
          callerId: currentUserId,
          callType,
          callerInfo,
          socketId: socket.id
        });
      } else {
        socket.emit('call_failed', { reason: 'User is offline' });
      }
    });

    socket.on('call_accepted', ({ callerId }) => {
      const sid = onlineUsers.get(callerId);
      if (sid) io.to(sid).emit('call_accepted', { accepterId: currentUserId });
    });

    socket.on('call_rejected', ({ callerId }) => {
      const sid = onlineUsers.get(callerId);
      if (sid) io.to(sid).emit('call_rejected', { rejecterId: currentUserId });
    });

    socket.on('call_ended', ({ receiverId }) => {
      const sid = onlineUsers.get(receiverId);
      if (sid) io.to(sid).emit('call_ended', { endedBy: currentUserId });
    });

    socket.on('webrtc_offer', ({ receiverId, offer }) => {
      const sid = onlineUsers.get(receiverId);
      if (sid) io.to(sid).emit('webrtc_offer', { senderId: currentUserId, offer });
    });

    socket.on('webrtc_answer', ({ receiverId, answer }) => {
      const sid = onlineUsers.get(receiverId);
      if (sid) io.to(sid).emit('webrtc_answer', { senderId: currentUserId, answer });
    });

    socket.on('webrtc_ice', ({ receiverId, candidate }) => {
      const sid = onlineUsers.get(receiverId);
      if (sid) io.to(sid).emit('webrtc_ice', { senderId: currentUserId, candidate });
    });

    socket.on('new_status', (status) => {
      io.emit('status_update', status);
    });

    socket.on('disconnect', async () => {
      if (currentUserId) {
        onlineUsers.delete(currentUserId);
        await supabase.from('users').update({ is_online: false, last_seen: new Date().toISOString() }).eq('id', currentUserId);
        io.emit('user_offline', { userId: currentUserId });
      }
    });
  });
}

module.exports = { initSocket, onlineUsers };
