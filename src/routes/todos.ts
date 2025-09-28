import { Router } from 'express'
import { z } from 'zod'
import { PrismaClient } from '@prisma/client'
import { AuthRequest } from '../middleware/auth.js'

const router = Router()
const prisma = new PrismaClient()

// Validation schemas
const createTodoSchema = z.object({
  text: z.string().min(1, 'Todo text is required').max(500, 'Todo text must be less than 500 characters'),
  completed: z.boolean().optional().default(false)
})

const updateTodoSchema = z.object({
  text: z.string().min(1, 'Todo text is required').max(500, 'Todo text must be less than 500 characters').optional(),
  completed: z.boolean().optional()
})

// Get all todos for the authenticated user
router.get('/', async (req: AuthRequest, res) => {
  try {
    const todos = await prisma.todo.findMany({
      where: { userId: req.user!.id },
      orderBy: { createdAt: 'desc' }
    })
    
    res.json(todos)
    
  } catch (error) {
    console.error('Get todos error:', error)
    res.status(500).json({
      error: 'Internal Server Error',
      message: 'Failed to fetch todos'
    })
  }
})

// Create a new todo
router.post('/', async (req: AuthRequest, res) => {
  try {
    const { text, completed } = createTodoSchema.parse(req.body)
    
    const todo = await prisma.todo.create({
      data: {
        text,
        completed,
        userId: req.user!.id
      }
    })
    
    // Emit real-time update
    const io = req.app.get('io')
    if (io) {
      io.emit('todo:created', todo)
    }
    
    res.status(201).json(todo)
    
  } catch (error) {
    console.error('Create todo error:', error)
    
    if (error instanceof z.ZodError) {
      return res.status(400).json({
        error: 'Validation Error',
        message: error.errors[0].message
      })
    }
    
    res.status(500).json({
      error: 'Internal Server Error',
      message: 'Failed to create todo'
    })
  }
})

// Update a todo
router.put('/:id', async (req: AuthRequest, res) => {
  try {
    const { id } = req.params
    const updates = updateTodoSchema.parse(req.body)
    
    // Check if todo exists and belongs to user
    const existingTodo = await prisma.todo.findFirst({
      where: {
        id,
        userId: req.user!.id
      }
    })
    
    if (!existingTodo) {
      return res.status(404).json({
        error: 'Todo not found',
        message: 'Todo does not exist or you do not have permission to update it'
      })
    }
    
    // Update todo with version increment for CRDT
    const todo = await prisma.todo.update({
      where: { id },
      data: {
        ...updates,
        version: existingTodo.version + 1,
        updatedAt: new Date()
      }
    })
    
    // Emit real-time update
    const io = req.app.get('io')
    if (io) {
      io.emit('todo:updated', todo)
    }
    
    res.json(todo)
    
  } catch (error) {
    console.error('Update todo error:', error)
    
    if (error instanceof z.ZodError) {
      return res.status(400).json({
        error: 'Validation Error',
        message: error.errors[0].message
      })
    }
    
    res.status(500).json({
      error: 'Internal Server Error',
      message: 'Failed to update todo'
    })
  }
})

// Delete a todo
router.delete('/:id', async (req: AuthRequest, res) => {
  try {
    const { id } = req.params
    
    // Check if todo exists and belongs to user
    const existingTodo = await prisma.todo.findFirst({
      where: {
        id,
        userId: req.user!.id
      }
    })
    
    if (!existingTodo) {
      return res.status(404).json({
        error: 'Todo not found',
        message: 'Todo does not exist or you do not have permission to delete it'
      })
    }
    
    await prisma.todo.delete({
      where: { id }
    })
    
    // Emit real-time update
    const io = req.app.get('io')
    if (io) {
      io.emit('todo:deleted', id)
    }
    
    res.status(204).send()
    
  } catch (error) {
    console.error('Delete todo error:', error)
    res.status(500).json({
      error: 'Internal Server Error',
      message: 'Failed to delete todo'
    })
  }
})

// Get a specific todo
router.get('/:id', async (req: AuthRequest, res) => {
  try {
    const { id } = req.params
    
    const todo = await prisma.todo.findFirst({
      where: {
        id,
        userId: req.user!.id
      }
    })
    
    if (!todo) {
      return res.status(404).json({
        error: 'Todo not found',
        message: 'Todo does not exist or you do not have permission to view it'
      })
    }
    
    res.json(todo)
    
  } catch (error) {
    console.error('Get todo error:', error)
    res.status(500).json({
      error: 'Internal Server Error',
      message: 'Failed to fetch todo'
    })
  }
})

export { router as todoRoutes }