const express = require('express');
const http = require('http');
const { Server } = require('socket.io');

const app = express();
const server = http.createServer(app);
const io = new Server(server);

app.use(express.static('public'));

const rooms = {};

function generateRoomCode() {
  let code;
  do {
    code = Math.floor(10000 + Math.random() * 90000).toString();
  } while (rooms[code]);
  return code;
}

// Bộ đếm thời gian toàn cục (Chạy mỗi giây)
setInterval(() => {
  for (let roomId in rooms) {
    const room = rooms[roomId];
    // Chỉ chạy đồng hồ khi có đủ 2 người và đang trong trận
    if (room.players.length === 2 && room.status === 'playing' && room.timers) {
      const turn = room.currentTurn;
      if (room.timers[turn] > 0) {
        room.timers[turn]--;
        io.to(roomId).emit('timer-tick', { timers: room.timers, turn: turn });

        if (room.timers[turn] === 0) {
          room.status = 'ended';
          const winner = turn === 'w' ? 'b' : 'w';
          io.to(roomId).emit('game-over', { winner: winner, reason: 'timeout' });
        }
      }
    }
  }
}, 1000);

io.on('connection', (socket) => {
  socket.on('create-room', ({ game }) => {
    const roomId = generateRoomCode();
    rooms[roomId] = { game, players: [], mode: 'private', fen: null, status: 'waiting' };
    socket.emit('room-ready', { roomId });
  });

  socket.on('quick-match', ({ game, elo }) => {
    // Tìm phòng đang chờ, cùng game, cách biệt Elo <= 300
    const openRoomId = Object.keys(rooms).find(id => 
      rooms[id].game === game && 
      rooms[id].mode === 'public' && 
      rooms[id].players.length === 1 &&
      Math.abs(rooms[id].players[0].elo - elo) <= 300
    );

    if (openRoomId) {
      socket.emit('room-ready', { roomId: openRoomId });
    } else {
      const roomId = generateRoomCode();
      rooms[roomId] = { game, players: [], mode: 'public', fen: null, status: 'waiting' };
      socket.emit('room-ready', { roomId });
    }
  });

  socket.on('join', ({ roomId, game, elo }) => {
    socket.join(roomId);
    if (!rooms[roomId]) {
      rooms[roomId] = { players: [], fen: null, game, mode: 'private', status: 'waiting' };
    }
    const room = rooms[roomId];

    if (room.players.length >= 2) {
      socket.emit('full');
      return;
    }

    const color = room.players.length === 0 ? 'w' : 'b';
    room.players.push({ id: socket.id, color, elo: elo || 1000 });
    socket.data.roomId = roomId;
    socket.data.color = color;

    socket.emit('joined', { color, fen: room.fen });

    if (room.players.length === 2) {
      room.status = 'playing';
      room.currentTurn = 'w';
      room.timers = { w: 300, b: 300 }; // 5 phút = 300 giây
      
      // Gửi thông tin Elo của cả 2 cho nhau xem
      const elos = { w: room.players[0].elo, b: room.players[1].elo };
      io.to(roomId).emit('start', { fen: room.fen, timers: room.timers, elos });
    }
  });

  socket.on('move', ({ roomId, fen, ...move }) => {
    const room = rooms[roomId];
    if (!room || room.status !== 'playing') return;
    
    room.fen = fen;
    
    // Cộng 2 giây cho người vừa đi xong
    const currentP = room.currentTurn;
    if (room.timers) room.timers[currentP] += 2;
    
    // Đổi lượt
    room.currentTurn = currentP === 'w' ? 'b' : 'w';
    
    socket.to(roomId).emit('move', { ...move, fen });
  });

  // Lắng nghe tín hiệu game kết thúc từ Client (Chiếu bí/Hòa)
  socket.on('game-ended', ({ roomId, winner }) => {
    const room = rooms[roomId];
    if (room) {
      room.status = 'ended';
      io.to(roomId).emit('game-over', { winner, reason: 'checkmate' });
    }
  });

    // Xử lý đầu hàng
  socket.on('resign', ({ roomId, color }) => {
    const room = rooms[roomId];
    if (!room) return;
    room.status = 'ended';
    const winner = color === 'w' ? 'b' : 'w';
    io.to(roomId).emit('game-over', { winner, reason: 'resign' });
  });
  socket.on('chat', ({ roomId, msg, sender }) => {
    io.to(roomId).emit('chat', { msg, sender });
  });

  socket.on('disconnect', () => {
    const { roomId } = socket.data;
    if (!roomId || !rooms[roomId]) return;
    
    rooms[roomId].players = rooms[roomId].players.filter(p => p.id !== socket.id);
    rooms[roomId].status = 'waiting';
    socket.to(roomId).emit('opponent-left');

    if (rooms[roomId].players.length === 0) delete rooms[roomId];
  });
});

server.listen(3000, () => console.log('Server chay tai http://localhost:3000'));