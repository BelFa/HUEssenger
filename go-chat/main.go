package main

import (
	"fmt"
	"go-chat/database"
	"go-chat/handlers"
	"net/http"
)

func corsMiddleware(next http.HandlerFunc) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Access-Control-Allow-Origin", "*")
		w.Header().Set("Access-Control-Allow-Methods", "GET, POST, OPTIONS, DELETE") // Добавили DELETE
		w.Header().Set("Access-Control-Allow-Headers", "Content-Type")
		if r.Method == "OPTIONS" {
			w.WriteHeader(http.StatusOK)
			return
		}
		next(w, r)
	}
}

func main() {
	database.InitDB()

	// Роуты
	http.HandleFunc("/create", corsMiddleware(handlers.CreateRoomHandler))
	http.HandleFunc("/ws", handlers.ServeWS)
	http.HandleFunc("/login", corsMiddleware(handlers.LoginHandler))
	http.HandleFunc("/register", corsMiddleware(handlers.Register))
	http.HandleFunc("/my-rooms", corsMiddleware(handlers.GetUserRoomsHandler))
	http.HandleFunc("/delete-room", corsMiddleware(handlers.DeleteRoomHandler))
	http.HandleFunc("/messages", corsMiddleware(handlers.GetMessagesHandler))

	http.Handle("/", http.FileServer(http.Dir("./static")))

	fmt.Println("🚀 Сервер запущен на http://localhost:8080")
	http.ListenAndServe(":8080", nil)
}
