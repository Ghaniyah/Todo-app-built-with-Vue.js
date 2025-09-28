import { Server, Socket } from 'socket.io'
import jwt from 'jsonwebtoken'
import { PrismaClient } from '@prisma/client'

const prisma = new PrismaClient()

interface AuthenticatedSocket extends Socket {
  userId?: string
  username?: string
}

// Store online users
const onlineUsers = new Map<string, { socketId: string; username: string }>()

export const setupSocketHandlers = (io: Server) => {
  // Authentication middleware for Socket.io
  io.use(async (socket: AuthenticatedSocket, next) => {
    try {
      const token = socket.handshake.auth.token
      
      if (!token) {
        return next(new Error('Authentication error: No token provided'))
      }
      
      if (!process.env.JWT_SECRET) {
        return next(new Error('JWT_SECRET not configured'))
      }
      
      const decoded = jwt.verify(token, process.env.JWT_SECRET) as any
      
      // Get user from database
      const user = await prisma.user.findUnique({
        where: { id: decoded.userId },
        select: {
          id: true,
          username: true,
          email: true
        }
      })
      
      if (!user) {
        return next(new Error('Authentication error: User not found'))
      }
      
      socket.userId = user.id
      socket.username = user.username
      
      next()
      
    } catch (error) {
      console.error('Socket authentication error:', error)
      next(new Error('Authentication error: Invalid token'))
    }
  })
  
  io.on('connection', (socket: AuthenticatedSocket) => {
    console.log(`User ${socket.username} connected (${socket.id})`)
    
    // Add user to online users
    if (socket.userId && socket.username) {
      onlineUsers.set(socket.userId, {
        socketId: socket.id,
        username: socket.username
      })
      
      // Broadcast updated online users list
      io.emit('users:online', Array.from(onlineUsers.values()).map(u => u.username))
    }
    
    // Handle chat messages
    socket.on('chat:send', async (data: { content: string }) => {
      try {
        if (!socket.userId || !socket.username) return
        
        // Save message to database
        const message = await prisma.chatMessage.create({
          data: {
            content: data.content,
            userId: socket.userId,
            type: 'TEXT'
          },
          include: {
            user: {
              select: {
                username: true,
                avatar: true
              }
            }
          }
        })
        
        // Broadcast message to all connected clients
        io.emit('chat:message', {
          id: message.id,
          content: message.content,
          userId: message.userId,
          username: message.user.username,
          avatar: message.user.avatar,
          timestamp: message.timestamp,
          type: message.type
        })
        
      } catch (error) {
        console.error('Chat message error:', error)
        socket.emit('error', { message: 'Failed to send message' })
      }
    })
    
    // Handle room joining
    socket.on('room:join', async (data: { roomId: string }) => {
      try {
        socket.join(data.roomId)
        console.log(`User ${socket.username} joined room ${data.roomId}`)
        
        // Send chat history for the room (for now, we'll send all messages)
        const messages = await prisma.chatMessage.findMany({
          take: 50,
          orderBy: { timestamp: 'desc' },
          include: {
            user: {
              select: {
                username: true,
                avatar: true
              }
            }
          }
        })
        
        const formattedMessages = messages.reverse().map(msg => ({
          id: msg.id,
          content: msg.content,
          userId: msg.userId,
          username: msg.user.username,
          avatar: msg.user.avatar,
          timestamp: msg.timestamp,
          type: msg.type
        }))
        
        socket.emit('chat:history', formattedMessages)
        
      } catch (error) {
        console.error('Room join error:', error)
        socket.emit('error', { message: 'Failed to join room' })
      }
    })
    
    // Handle room leaving
    socket.on('room:leave', (data: { roomId: string }) => {
      socket.leave(data.roomId)
      console.log(`User ${socket.username} left room ${data.roomId}`)
    })
    
    // Handle todo updates for real-time sync
    socket.on('todo:update', (todo) => {
      // Broadcast todo update to other clients (excluding sender)
      socket.broadcast.emit('todo:updated', todo)
    })
    
    // Handle CRDT updates
    socket.on('crdt:update', (update: Uint8Array) => {
      // Broadcast CRDT update to other clients (excluding sender)
      socket.broadcast.emit('crdt:update', update)
    })
    
    // Handle disconnection
    socket.on('disconnect', () => {
      console.log(`User ${socket.username} disconnected (${socket.id})`)
      
      // Remove user from online users
      if (socket.userId) {
        onlineUsers.delete(socket.userId)
        
        // Broadcast updated online users list
        io.emit('users:online', Array.from(onlineUsers.values()).map(u => u.username))
      }
    })
    
    // Handle errors
    socket.on('error', (error) => {
      console.error('Socket error:', error)
    })
  })
  
  // Store io instance for use in routes
  io.engine.on('connection_error', (err) => {
    console.error('Socket.io connection error:', err)
  })
  
  return io
}