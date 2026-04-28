package database

import (
	"database/sql"
	"fmt"
	"log"

	_ "github.com/lib/pq"
)

var DB *sql.DB

func InitDB() {
	// Настройки подключения (замени password на свой)
	connStr := "host=localhost port=5432 user=postgres password=your_password dbname=go_chat sslmode=disable"

	var err error
	DB, err = sql.Open("postgres", connStr)
	if err != nil {
		log.Fatal("Ошибка подключения к БД:", err)
	}

	if err = DB.Ping(); err != nil {
		log.Fatal("База недоступна:", err)
	}

	// Твоя схема таблиц
	schema := `
	CREATE TABLE IF NOT EXISTS users (
		id SERIAL PRIMARY KEY,
		username VARCHAR(50) UNIQUE NOT NULL,
		password_hash TEXT NOT NULL,
		last_seen TIMESTAMP DEFAULT NOW()
	);
	CREATE TABLE IF NOT EXISTS chats (
		id SERIAL PRIMARY KEY,
		name VARCHAR(100), 
		is_group BOOLEAN DEFAULT FALSE,
		created_at TIMESTAMP DEFAULT NOW()
	);
	CREATE TABLE IF NOT EXISTS chat_members (
		chat_id INTEGER REFERENCES chats(id) ON DELETE CASCADE,
		user_id INTEGER REFERENCES users(id) ON DELETE CASCADE,
		PRIMARY KEY (chat_id, user_id)
	);
	CREATE TABLE IF NOT EXISTS messages (
		id BIGSERIAL PRIMARY KEY,
		chat_id INTEGER REFERENCES chats(id) ON DELETE CASCADE,
		sender_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
		content TEXT NOT NULL,
		created_at TIMESTAMP DEFAULT NOW()
	);`

	_, err = DB.Exec(schema)
	if err != nil {
		log.Fatal("Ошибка при создании таблиц:", err)
	}

	fmt.Println("✅ PostgreSQL подключен, таблицы проверены.")
}
