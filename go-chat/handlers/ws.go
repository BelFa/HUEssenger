package handlers

import (
	"log"
	"net/http"
	"sync"

	"go-chat/database"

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
	RoomID        int    `json:"room_id,omitempty"` // Добавлено: вдруг фронт шлет это поле
	RequesterNick string `json:"requester_nick,omitempty"`
	TargetNick    string `json:"target_nick,omitempty"`
	Sender        string `json:"sender,omitempty"`
}

func ServeWS(w http.ResponseWriter, r *http.Request) {
	userID := r.URL.Query().Get("user_id")
	userNick := r.URL.Query().Get("nick")
	if userID == "" || userNick == "" {
		return
	}

	conn, err := upgrader.Upgrade(w, r, nil)
	if err != nil {
		log.Println("Ошибка WS:", err)
		return
	}

	mu.Lock()
	clients[userNick] = conn
	mu.Unlock()
	log.Printf("✅ Пользователь %s подключился к WebSocket", userNick)

	defer func() {
		mu.Lock()
		delete(clients, userNick)
		mu.Unlock()
		conn.Close()
		log.Printf("❌ Пользователь %s отключился", userNick)
	}()

	for {
		var msg WSMessage
		if err := conn.ReadJSON(&msg); err != nil {
			break
		}

		// Логируем все входящие пакеты для отладки
		log.Printf("📥 Получено WS сообщение: %+v", msg)

		switch msg.Type {
		case "join_request":
			handleJoinRequest(conn, userNick, msg.Code)
		case "approve_join": // Владелец одобряет запрос по коду
			handleDecision(msg.Code, msg.RequesterNick, true)
		case "reject_join":
			handleDecision(msg.Code, msg.RequesterNick, false)
		case "invite":
			log.Printf("📩 Попытка инвайта: от %s к %s", userNick, msg.TargetNick)
			handleInvite(msg.TargetNick, msg.Code, userNick)
		case "accept_invite": // Приглашенный принимает инвайт
			handleAcceptInvite(msg.Code, userNick)
		case "message":
			handleChatMessage(msg)
		default:
			log.Println("⚠️ Неизвестный тип сообщения:", msg.Type)
		}
	}
}

func handleInvite(targetNick string, roomCode string, senderNick string) {
	mu.Lock()
	targetConn, isOnline := clients[targetNick]
	mu.Unlock()

	// Находим ID комнаты
	var roomID int
	err := database.DB.QueryRow("SELECT id FROM rooms WHERE code = $1", roomCode).Scan(&roomID)
	if err != nil {
		log.Println("❌ Комната не найдена при инвайте:", roomCode)
		return
	}

	// Добавляем приглашённого в участники (на всякий случай)
	_, err = database.DB.Exec(`
		INSERT INTO room_participants (room_id, user_id) 
		SELECT $1, id FROM users WHERE username = $2 
		ON CONFLICT DO NOTHING`, roomID, targetNick)

	if err != nil {
		log.Println("Ошибка добавления участника при инвайте:", err)
	}

	// Отправляем правильный тип уведомления
	if isOnline {
		err = targetConn.WriteJSON(map[string]interface{}{
			"type":        "incoming_invite", // ← ИСПРАВИЛИ
			"room_code":   roomCode,
			"sender_nick": senderNick,
		})
		if err != nil {
			log.Println("Ошибка отправки уведомления:", err)
		}
	} else {
		log.Printf("Пользователь %s не в сети, уведомление не отправлено", targetNick)
	}
}

func handleAcceptInvite(roomCode string, acceptingUserNick string) {
	var roomID int
	err := database.DB.QueryRow("SELECT id FROM rooms WHERE code = $1", roomCode).Scan(&roomID)
	if err == nil {
		// Записываем того, кто принял инвайт, в БД
		database.DB.Exec("INSERT INTO room_participants (room_id, user_id) SELECT $1, id FROM users WHERE username = $2 ON CONFLICT DO NOTHING", roomID, acceptingUserNick)
	}

	mu.Lock()
	targetConn, isOnline := clients[acceptingUserNick]
	mu.Unlock()

	if isOnline {
		targetConn.WriteJSON(map[string]interface{}{
			"type": "join_approved",
			"code": roomCode,
		})
	}
}

func handleChatMessage(msg WSMessage) {
	// Защита: ищем ID комнаты либо в chat_id, либо в room_id
	actualRoomID := msg.ChatID
	if msg.RoomID != 0 {
		actualRoomID = msg.RoomID
	}

	if actualRoomID == 0 || msg.Sender == "" || msg.Text == "" {
		log.Println("❌ Ошибка: В сообщении отсутствуют важные данные! ID комнаты, текст или отправитель пусты.")
		return
	}

	// 1. Сохраняем в БД
	_, err := database.DB.Exec(
		"INSERT INTO messages (room_id, sender_nick, text) VALUES ($1, $2, $3)",
		actualRoomID, msg.Sender, msg.Text,
	)
	if err != nil {
		log.Println("❌ Ошибка сохранения сообщения в БД:", err)
		return
	}

	// 2. Ищем участников комнаты
	rows, err := database.DB.Query(`
		SELECT u.username FROM room_participants rp
		JOIN users u ON rp.user_id = u.id
		WHERE rp.room_id = $1`, actualRoomID)

	if err != nil {
		log.Println("❌ Ошибка получения участников чата:", err)
		return
	}
	defer rows.Close()

	var participants []string
	for rows.Next() {
		var nick string
		rows.Scan(&nick)
		participants = append(participants, nick)
	}

	// 3. Рассылаем всем онлайн-участникам
	mu.Lock()
	defer mu.Unlock()
	for _, pNick := range participants {
		if conn, ok := clients[pNick]; ok {
			conn.WriteJSON(map[string]interface{}{
				"type":    "message",
				"room_id": actualRoomID, // Отправляем обратно room_id
				"sender":  msg.Sender,
				"text":    msg.Text,
			})
		}
	}
	log.Printf("✉️ Сообщение от %s разослано %d участникам чата", msg.Sender, len(participants))
}

func handleJoinRequest(conn *websocket.Conn, requesterNick string, roomCode string) {
	var ownerID int
	// Ищем ID создателя комнаты
	err := database.DB.QueryRow("SELECT creator_id FROM rooms WHERE code = $1", roomCode).Scan(&ownerID)
	if err != nil {
		conn.WriteJSON(map[string]interface{}{"type": "join_rejected"})
		return
	}

	var ownerNick string
	// Узнаем ник создателя
	err = database.DB.QueryRow("SELECT username FROM users WHERE id = $1", ownerID).Scan(&ownerNick)
	if err != nil {
		conn.WriteJSON(map[string]interface{}{"type": "join_rejected"})
		return
	}

	mu.Lock()
	ownerConn, isOnline := clients[ownerNick]
	mu.Unlock()

	if isOnline {
		// Пересылаем запрос владельцу (у него вылезет модалка)
		ownerConn.WriteJSON(map[string]interface{}{
			"type":           "incoming_request",
			"requester_nick": requesterNick,
			"room_code":      roomCode,
		})
	} else {
		// ВЛАДЕЛЕЦ НЕ В СЕТИ — убиваем Ждуна сразу
		conn.WriteJSON(map[string]interface{}{"type": "join_rejected"})
	}
}

func handleDecision(roomCode string, requesterNick string, isApproved bool) {
	mu.Lock()
	targetConn, isOnline := clients[requesterNick]
	mu.Unlock()

	if isApproved {
		var roomID int
		err := database.DB.QueryRow("SELECT id FROM rooms WHERE code = $1", roomCode).Scan(&roomID)
		if err == nil {
			database.DB.Exec("INSERT INTO room_participants (room_id, user_id) SELECT $1, id FROM users WHERE username = $2 ON CONFLICT DO NOTHING", roomID, requesterNick)
		}

		if isOnline {
			targetConn.WriteJSON(map[string]interface{}{
				"type": "join_approved",
				"code": roomCode,
			})
		}
	} else {
		if isOnline {
			targetConn.WriteJSON(map[string]interface{}{"type": "join_rejected"})
		}
	}
}
