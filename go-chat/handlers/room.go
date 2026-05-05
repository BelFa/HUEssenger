package handlers

import (
	"encoding/json"
	"go-chat/database"
	"log"
	"net/http"
)

type CreateRoomReq struct {
	CreatorID   int    `json:"creator_id"`
	InvitedNick string `json:"invited_nick"`
	Code        string `json:"code"`
}

type RoomResponse struct {
	ID   int    `json:"id"`
	Name string `json:"name"`
	Code string `json:"code"`
}

// Создание комнаты
func CreateRoomHandler(w http.ResponseWriter, r *http.Request) {
	var req CreateRoomReq
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		http.Error(w, "Ошибка данных", http.StatusBadRequest)
		return
	}

	// 1. Создаем комнату
	var roomID int
	err := database.DB.QueryRow(
		"INSERT INTO rooms (code, creator_id) VALUES ($1, $2) RETURNING id",
		req.Code, req.CreatorID,
	).Scan(&roomID)

	if err != nil {
		http.Error(w, "Не удалось создать комнату", http.StatusInternalServerError)
		return
	}

	// 2. Добавляем создателя в участники
	_, err = database.DB.Exec("INSERT INTO room_participants (room_id, user_id) VALUES ($1, $2)", roomID, req.CreatorID)

	w.WriteHeader(http.StatusOK)
}

// Получение списка комнат юзера
func GetUserRoomsHandler(w http.ResponseWriter, r *http.Request) {
	userID := r.URL.Query().Get("user_id")

	// Запрос на получение всех комнат, где состоит пользователь
	rows, err := database.DB.Query(`
		SELECT r.id, r.code FROM rooms r
		JOIN room_participants rp ON r.id = rp.room_id
		WHERE rp.user_id = $1
	`, userID)

	if err != nil {
		log.Println("Ошибка запроса комнат:", err)
		http.Error(w, "Ошибка БД", 500)
		return
	}
	defer rows.Close()

	var userRooms []RoomResponse // Используем одно четкое имя переменной
	for rows.Next() {
		var room RoomResponse
		var rawCode string

		// Сканируем данные из текущей строки
		if err := rows.Scan(&room.ID, &rawCode); err != nil {
			log.Println("Ошибка Scan:", err)
			continue
		}

		room.Name = "Комната " + rawCode
		room.Code = rawCode
		userRooms = append(userRooms, room)
	}

	// Отправляем заполненный массив обратно на фронтенд
	w.Header().Set("Content-Type", "application/json")
	json.NewEncoder(w).Encode(userRooms)
}

// Удаление / Выход из чата
func DeleteRoomHandler(w http.ResponseWriter, r *http.Request) {
	roomID := r.URL.Query().Get("room_id")
	userID := r.URL.Query().Get("user_id")
	mode := r.URL.Query().Get("mode") // "me" или "all"

	if mode == "all" {
		// Удаляем всю комнату (каскадно удалятся участники и сообщения)
		database.DB.Exec("DELETE FROM rooms WHERE id = $1", roomID)
	} else {
		// Удаляем только себя из участников
		database.DB.Exec("DELETE FROM room_participants WHERE room_id = $1 AND user_id = $2", roomID, userID)
	}

	w.WriteHeader(http.StatusOK)
}

// История сообщений
func GetMessagesHandler(w http.ResponseWriter, r *http.Request) {
	roomID := r.URL.Query().Get("room_id")
	rows, err := database.DB.Query("SELECT sender_nick, text FROM messages WHERE room_id = $1 ORDER BY created_at ASC", roomID)

	if err != nil {
		http.Error(w, "Ошибка БД", 500)
		return
	}
	defer rows.Close()

	var msgs []map[string]string
	for rows.Next() {
		var nick, text string
		rows.Scan(&nick, &text)
		msgs = append(msgs, map[string]string{"sender": nick, "text": text})
	}

	if msgs == nil {
		msgs = []map[string]string{}
	}

	w.Header().Set("Content-Type", "application/json")
	json.NewEncoder(w).Encode(msgs)
}
