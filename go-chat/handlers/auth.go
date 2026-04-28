package handlers

import (
	"database/sql"
	"encoding/json"
	"go-chat/database"
	"net/http"

	_ "github.com/lib/pq"
)

type AuthRequest struct {
	Username string `json:"username"`
	Password string `json:"password"`
}

type UserResponse struct {
	ID       int    `json:"id"`
	Username string `json:"username"`
}

func Register(w http.ResponseWriter, r *http.Request) {
	var req AuthRequest
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		http.Error(w, "Ошибка данных", http.StatusBadRequest)
		return
	}

	_, err := database.DB.Exec(
		"INSERT INTO users (username, password_hash) VALUES ($1, $2)",
		req.Username, req.Password,
	)

	if err != nil {
		http.Error(w, "Ник уже занят", http.StatusConflict)
		return
	}

	w.WriteHeader(http.StatusCreated)
	json.NewEncoder(w).Encode(map[string]string{"message": "Успешно"})
}

func LoginHandler(w http.ResponseWriter, r *http.Request) {
	var req AuthRequest
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		http.Error(w, "Invalid request", http.StatusBadRequest)
		return
	}

	var user UserResponse
	var passwordHash string

	err := database.DB.QueryRow(
		"SELECT id, username, password_hash FROM users WHERE username = $1",
		req.Username,
	).Scan(&user.ID, &user.Username, &passwordHash)

	if err == sql.ErrNoRows || passwordHash != req.Password {
		http.Error(w, "Ошибка авторизации", http.StatusUnauthorized)
		return
	}

	w.Header().Set("Content-Type", "application/json")
	json.NewEncoder(w).Encode(user)
}

func CreateRoomHandler(w http.ResponseWriter, r *http.Request) {
	var req struct {
		CreatorID int    `json:"creator_id"`
		Code      string `json:"code"`
	}

	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		http.Error(w, "Bad request", http.StatusBadRequest)
		return
	}

	var roomID int
	err := database.DB.QueryRow(
		"INSERT INTO rooms (code, creator_id) VALUES ($1, $2) RETURNING id",
		req.Code, req.CreatorID,
	).Scan(&roomID)

	if err != nil {
		http.Error(w, "Код комнаты уже занят", http.StatusConflict)
		return
	}

	database.DB.Exec("INSERT INTO room_participants (room_id, user_id) VALUES ($1, $2)", roomID, req.CreatorID)

	w.WriteHeader(http.StatusCreated)
	json.NewEncoder(w).Encode(map[string]interface{}{"status": "ok", "room_id": roomID})
}
