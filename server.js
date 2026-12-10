const express = require('express');
const http = require('http');
const { Server } = require('socket.io');

const app = express();
const server = http.createServer(app);
const io = new Server(server);

app.use(express.static('public'));

const rooms = {}; // Lưu trữ tất cả các phòng

// Hàm tạo mã phòng ngẫu nhiên 5 chữ số
function generateRoomCode() {
  let code;
  do {
    code = Math.floor(10000 + Math.random() * 90000).toString();
  } while (rooms[code]); // Đảm bảo mã không bị trùng
  return code;
}

io.on('connection', (socket) => {
  
  // 1. TẠO PHÒNG RIÊNG (PRIVATE)
  socket.on('create-room', ({ game }) => {
    const roomId = generateRoomCode();
    rooms[roomId] = { game, players: [], mode: 'private', fen: null };
    socket.emit('room-ready', { roomId });
  });

  // 2. GHÉP TRẬN NGẪU NHIÊN (PUBLIC)
  socket.on('quick-match', ({ game }) => {
    // Tìm một phòng đang chờ, cùng game, chế độ public, và mới có 1 người
    const openRoomId = Object.keys(rooms).find(id => 
      rooms[id].game === game && 
      rooms[id].mode === 'public' && 
      rooms[id].players.length === 1
    );

    if (openRoomId) {
      // Nếu có phòng đang chờ -> Trả về mã phòng đó
      socket.emit('room-ready', { roomId: openRoomId });
    } else {
      // Nếu không có -> Tạo phòng public mới
      const roomId = generateRoomCode();
      rooms[roomId] = { game, players: [], mode: 'public', fen: null };
      socket.emit('room-ready', { roomId });
    }
  });

  // 3. VÀO PHÒNG (BẰNG MÃ CODE)
  socket.on('join', ({ roomId, game }) => {
    socket.join(roomId);
    
    // Nếu phòng chưa tồn tại (do ai đó tự gõ mã bừa), tạo mới
    if (!rooms[roomId]) {
      rooms[roomId] = { players: [], fen: null, game, mode: 'private' };
    }
    const room = rooms[roomId];

    if (room.players.length >= 2) {
      socket.emit('full');
      return;
    }

    const color = room.players.length === 0 ? 'w' : 'b';
    room.players.push({ id: socket.id, color });
    socket.data.roomId = roomId;
    socket.data.color = color;

    socket.emit('joined', { color, fen: room.fen });

    if (room.players.length === 2) {
      io.to(roomId).emit('start', { fen: room.fen });
    }
  });

  socket.on('move', ({ roomId, fen, ...move }) => {
    const room = rooms[roomId];
    if (!room) return;
    room.fen = fen;
    socket.to(roomId).emit('move', { ...move, fen });
  });

  socket.on('new-game', ({ roomId }) => {
    const room = rooms[roomId];
    if (!room) return;
    room.fen = null;
    io.to(roomId).emit('new-game');
  });

  socket.on('chat', ({ roomId, msg, sender }) => {
    io.to(roomId).emit('chat', { msg, sender });
  });

  socket.on('disconnect', () => {
    const { roomId } = socket.data;
    if (!roomId || !rooms[roomId]) return;
    rooms[roomId].players = rooms[roomId].players.filter(p => p.id !== socket.id);
    if (rooms[roomId].players.length === 0) delete rooms[roomId];
  });
});

server.listen(3000, () => console.log('Server chay tai http://localhost:3000'));