package handlers

import (
	"database/sql"
	"log"
	"net/http"
	"sync"
	"time"

	"go-chat/database" // ВАЖНО: импортируем твой пакет

	"github.com/gorilla/websocket"
	_ "github.com/lib/pq"
)

var upgrader = websocket.Upgrader{
	CheckOrigin: func(r *http.Request) bool { return true },
}

var clients = make(map[string]*websocket.Conn)
var mu sync.Mutex
var pendingRequests = sync.Map{}

type WSMessage struct {
	Type          string `json:"type"`
	Code          string `json:"code,omitempty"`
	Text          string `json:"text,omitempty"`
	ChatID        int    `json:"chat_id,omitempty"`
	RequesterNick string `json:"requester_nick,omitempty"`
	TargetNick    string `json:"target_nick,omitempty"`
}

func ServeWS(w http.ResponseWriter, r *http.Request) {
	userID := r.URL.Query().Get("user_id")
	userNick := r.URL.Query().Get("nick")
	if userID == "" || userNick == "" {
		return
	}

	conn, err := upgrader.Upgrade(w, r, nil)
	if err != nil {
		log.Println(err)
		return
	}

	mu.Lock()
	clients[userNick] = conn
	mu.Unlock()

	defer func() {
		mu.Lock()
		delete(clients, userNick)
		mu.Unlock()
		conn.Close()
	}()

	for {
		var msg WSMessage
		if err := conn.ReadJSON(&msg); err != nil {
			break
		}

		switch msg.Type {
		case "join_request":
			handleJoinRequest(conn, userNick, msg.Code)
		case "approve_join":
			handleDecision(msg.Code, msg.RequesterNick, true)
		case "reject_join":
			handleDecision(msg.Code, msg.RequesterNick, false)
		}
	}
}

func handleJoinRequest(conn *websocket.Conn, requesterNick string, code string) {
	var creatorNick string
	// ИСПОЛЬЗУЕМ database.DB
	err := database.DB.QueryRow(`
		SELECT u.username FROM rooms r 
		JOIN users u ON r.creator_id = u.id 
		WHERE r.code = $1`, code).Scan(&creatorNick)

	if err == sql.ErrNoRows {
		conn.WriteJSON(map[string]string{"type": "error", "message": "Комната не найдена"})
		return
	}

	requestKey := code + "_" + requesterNick
	pendingRequests.Store(requestKey, true)

	mu.Lock()
	if creatorConn, ok := clients[creatorNick]; ok {
		creatorConn.WriteJSON(map[string]interface{}{
			"type":           "incoming_request",
			"requester_nick": requesterNick,
			"room_code":      code,
		})
	}
	mu.Unlock()

	time.AfterFunc(30*time.Second, func() {
		if _, exists := pendingRequests.Load(requestKey); exists {
			pendingRequests.Delete(requestKey)
			mu.Lock()
			if reqConn, ok := clients[requesterNick]; ok {
				reqConn.WriteJSON(map[string]string{"type": "join_rejected", "reason": "timeout"})
			}
			mu.Unlock()
		}
	})
}

func handleDecision(code string, requesterNick string, approved bool) {
	requestKey := code + "_" + requesterNick
	pendingRequests.Delete(requestKey)

	mu.Lock()
	reqConn, isOnline := clients[requesterNick]
	mu.Unlock()

	if !isOnline {
		return
	}

	if approved {
		// ИСПОЛЬЗУЕМ database.DB
		_, err := database.DB.Exec(`
			INSERT INTO room_participants (room_id, user_id) 
			SELECT id, (SELECT id FROM users WHERE username = $2) 
			FROM rooms WHERE code = $1`, code, requesterNick)

		if err == nil {
			reqConn.WriteJSON(map[string]string{"type": "join_approved", "code": code})
		}
	} else {
		reqConn.WriteJSON(map[string]string{"type": "join_rejected", "reason": "denied"})
	}
}
