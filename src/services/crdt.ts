import { Server as HttpServer } from 'http'
import { WebSocketServer } from 'ws'
import * as Y from 'yjs'
import { setupWSConnection } from 'y-websocket/bin/utils'

// Store for Yjs documents
const docs = new Map<string, Y.Doc>()

export const setupCRDTServer = (server: HttpServer) => {
  // Create WebSocket server for Yjs
  const wss = new WebSocketServer({ 
    server,
    path: '/yjs'
  })

  wss.on('connection', (ws, req) => {
    console.log('CRDT WebSocket connection established')
    
    // Extract room name from URL or use default
    const url = new URL(req.url!, `http://${req.headers.host}`)
    const roomName = url.searchParams.get('room') || 'vue-todo-room'
    
    // Get or create Yjs document for the room
    let doc = docs.get(roomName)
    if (!doc) {
      doc = new Y.Doc()
      docs.set(roomName, doc)
      
      // Set up document persistence (in production, you'd want to persist to database)
      doc.on('update', (update: Uint8Array) => {
        // Here you could save the update to a database for persistence
        console.log(`CRDT update for room ${roomName}:`, update.length, 'bytes')
      })
    }
    
    // Setup WebSocket connection with Yjs utilities
    setupWSConnection(ws, req, { 
      docName: roomName,
      gc: true // Enable garbage collection
    })
    
    ws.on('close', () => {
      console.log('CRDT WebSocket connection closed')
    })
    
    ws.on('error', (error) => {
      console.error('CRDT WebSocket error:', error)
    })
  })

  // Cleanup function for graceful shutdown
  const cleanup = () => {
    docs.forEach((doc, roomName) => {
      console.log(`Cleaning up CRDT document for room: ${roomName}`)
      doc.destroy()
    })
    docs.clear()
    wss.close()
  }

  // Handle server shutdown
  process.on('SIGTERM', cleanup)
  process.on('SIGINT', cleanup)

  console.log('🔄 CRDT WebSocket server setup complete')
  
  return { wss, docs }
}