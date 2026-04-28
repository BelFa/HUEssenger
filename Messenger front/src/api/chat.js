// api/chat.js
const API_URL = 'http://localhost:8080';
const WS_URL = 'ws://localhost:8080';

// Создание комнаты
export const createRoom = async () => {
  try {
    const response = await fetch(`${API_URL}/create`);
    if (!response.ok) {
      throw new Error('Failed to create room');
    }
    return await response.json();
  } catch (error) {
    console.error('Create room error:', error);
    throw error;
  }
};

// Подключение к WebSocket
export const connectToRoom = (token, nick) => {
  const ws = new WebSocket(`${WS_URL}/ws?token=${encodeURIComponent(token)}&nick=${encodeURIComponent(nick)}`);
  return ws;
};

// Моковые функции для совместимости (пока нет реальной авторизации)
export const mockLogin = async ({ email, password }) => {
  // Пока просто пропускаем
  return { success: true };
};

export const mockRegister = async ({ username, email, password }) => {
  // Пока просто пропускаем
  return { success: true };
};