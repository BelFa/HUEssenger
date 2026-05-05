import { useState, useRef, useEffect } from "react";
import CryptoJS from "crypto-js";
import zhdun from "../assets/zhdun.png";

// --- ФУНКЦИИ ШИФРОВАНИЯ (E2EE) ---
const encryptMessage = (text, secretKey) => {
  return CryptoJS.AES.encrypt(text, secretKey).toString();
};

const decryptMessage = (cipherText, secretKey) => {
  try {
    const bytes = CryptoJS.AES.decrypt(cipherText, secretKey);
    const originalText = bytes.toString(CryptoJS.enc.Utf8);
    return originalText || cipherText;
  } catch (e) {
    return cipherText;
  }
};

export default function ChatPage({ onNavigate, currentUser }) {
  const [activeChat, setActiveChat] = useState(null);
  const [messages, setMessages] = useState([]);
  const [input, setInput] = useState("");
  
  const [inviteNick, setInviteNick] = useState("");
  const [joinCode, setJoinCode] = useState("");
  
  const [waitingApproval, setWaitingApproval] = useState(false);
  const [incomingRequest, setIncomingRequest] = useState(null);
  const [rooms, setRooms] = useState([]);

  const wsRef = useRef(null);
  const activeChatRef = useRef(null); 
  
  const myNick = currentUser?.username || "Guest";

  // Чтобы WebSocket всегда видел актуальный ID активного чата
  useEffect(() => {
    activeChatRef.current = activeChat;
  }, [activeChat]);

  // --- ЗАГРУЗКА СПИСКА КОМНАТ ---
  const fetchRooms = async () => {
    try {
      const response = await fetch(`http://localhost:8080/my-rooms?user_id=${currentUser.id}`);
      if (response.ok) {
        const data = await response.json();
        setRooms(data || []);
      }
    } catch (err) {
      console.error("Ошибка загрузки списка комнат:", err);
    }
  };

  // --- ЗАГРУЗКА ИСТОРИИ СООБЩЕНИЙ ---
  useEffect(() => {
    if (activeChat) {
      const loadMessages = async () => {
        try {
          const res = await fetch(`http://localhost:8080/messages?room_id=${activeChat}`);
          if (res.ok) {
            const data = await res.json();
            setMessages(data.map(m => ({
              sender: m.sender,
              text: m.text, 
              isMe: m.sender === myNick
            })));
          }
        } catch (err) {
          console.error("Ошибка загрузки истории:", err);
        }
      };
      loadMessages();
    } else {
      setMessages([]);
    }
  }, [activeChat, myNick]);

  // --- WEBSOCKET ЛОГИКА ---
  useEffect(() => {
    fetchRooms(); // Загружаем комнаты при входе

    const ws = new WebSocket(`ws://localhost:8080/ws?user_id=${currentUser.id}&nick=${myNick}`);
    wsRef.current = ws;

    ws.onmessage = (event) => {
      const data = JSON.parse(event.data);
      console.log("Новое сообщение от сервера:", data); // Для отладки
      
      // 1. Обработка обычных сообщений
      if (data.type === "message") {
        if (data.chat_id === activeChatRef.current || data.room_id === activeChatRef.current) {
          setMessages((prev) => [...prev, { 
            sender: data.sender, 
            text: data.text, 
            isMe: data.sender === myNick 
          }]);
        }
      }
      
      // 2. Кто-то стучится к нам (запрос по коду)
      if (data.type === "incoming_request") {
        fetchRooms(); // СРАЗУ обновляем список, чтобы чат появился в боковой панели
        setIncomingRequest({ 
          type: "request",
          username: data.requester_nick, 
          code: data.room_code, 
          timeLeft: 30 
        });
      }

      // 3. Кто-то прислал нам инвайт
      if (data.type === "incoming_invite") {
        fetchRooms(); // СРАЗУ обновляем список
        setIncomingRequest({ 
          type: "invite",
          username: data.sender_nick, 
          code: data.room_code, 
          timeLeft: 30 
        });
      }

      // 4. Нас пустили в комнату (одобрение)
      if (data.type === "join_approved") {
        setWaitingApproval(false); 
        fetchRooms(); 
        alert(`Доступ разрешен в комнату: ${data.code}`);
      }
      
      if (data.type === "join_rejected") {
        setWaitingApproval(false);
        alert("В доступе отказано.");
      }
    };

    return () => {
      if (wsRef.current) wsRef.current.close();
    };
  }, [currentUser.id, myNick]);

  // --- ОБРАБОТЧИКИ (HANDLERS) ---

  const handleCreateRoom = async () => {
  const targetUser = inviteNick.trim();
  if (!targetUser) {
    alert("Введите ник пользователя");
    return;
  }

  const generatedCode = Math.random().toString(36).substring(2, 8).toUpperCase();

  try {
    const response = await fetch("http://localhost:8080/create", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        creator_id: currentUser.id,
        invited_nick: targetUser,
        code: generatedCode
      }),
    });

    const data = await response.json().catch(() => ({}));

    if (response.ok) {
      alert(`✅ Комната создана!\nКод: ${generatedCode}\nПриглашение отправлено: ${targetUser}`);

      // Отправляем WebSocket уведомление
      if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
        wsRef.current.send(JSON.stringify({
          type: "invite",
          target_nick: targetUser,
          code: generatedCode
        }));
      }

      setInviteNick("");
      fetchRooms(); // Обновляем список комнат
    } else {
      alert("Ошибка: " + (data.message || "Не удалось создать комнату"));
    }
  } catch (err) {
    console.error(err);
    alert("Ошибка соединения с сервером");
  }
};

  const handleJoinRoom = () => {
    const code = joinCode.trim();
    if (!code || !wsRef.current) return;
    
    wsRef.current.send(JSON.stringify({ type: "join_request", code: code }));
    setWaitingApproval(true); 
    
    // Таймер Ждуна (15 сек), чтобы не висеть вечно
    setTimeout(() => {
      setWaitingApproval((prev) => {
        if (prev) {
          alert("Время ожидания истекло.");
          return false;
        }
        return prev;
      });
    }, 15000);
  };

  const handleApprove = (isApproved) => {
    if (!wsRef.current || !incomingRequest) return;

    if (incomingRequest.type === "request") {
      wsRef.current.send(JSON.stringify({ 
        type: isApproved ? "approve_join" : "reject_join", 
        requester_nick: incomingRequest.username,
        code: incomingRequest.code 
      }));
    } else if (incomingRequest.type === "invite") {
      if (isApproved) {
        wsRef.current.send(JSON.stringify({ 
          type: "accept_invite", 
          code: incomingRequest.code 
        }));
      }
    }
    
    // После решения даем серверу время обновить БД и обновляем список
    setTimeout(fetchRooms, 300); 
    setIncomingRequest(null);
  };

  const send = () => {
    if (!input.trim() || !wsRef.current || !activeChat) return;
    
    const activeRoom = rooms.find((c) => c.id === activeChat);
    const roomKey = activeRoom ? activeRoom.code : "";
    
    if (!roomKey) {
        alert("Ошибка: ключ шифрования не найден");
        return;
    }

    const encryptedText = encryptMessage(input, roomKey);

    wsRef.current.send(JSON.stringify({ 
      type: "message", 
      chat_id: activeChat, 
      text: encryptedText, 
      sender: myNick 
    }));
    setInput("");
  };

  const handleDeleteRoom = async (roomId, mode) => {
    const msg = mode === 'all' ? "Удалить чат для ВСЕХ?" : "Выйти из чата?";
    if (!window.confirm(msg)) return;

    try {
      const res = await fetch(`http://localhost:8080/delete-room?room_id=${roomId}&user_id=${currentUser.id}&mode=${mode}`, {
        method: "DELETE",
      });
      if (res.ok) {
        setActiveChat(null); 
        fetchRooms();
      }
    } catch (err) {
      alert("Ошибка удаления");
    }
  };

  // Таймер для модалки уведомления
  useEffect(() => {
    let timer;
    if (incomingRequest && incomingRequest.timeLeft > 0) {
      timer = setTimeout(() => {
        setIncomingRequest(prev => ({ ...prev, timeLeft: prev.timeLeft - 1 }));
      }, 1000);
    } else if (incomingRequest && incomingRequest.timeLeft === 0) {
      setIncomingRequest(null);
    }
    return () => clearTimeout(timer);
  }, [incomingRequest]);

  const currentRoomKey = rooms.find((c) => c.id === activeChat)?.code || "";

  return (
    <div className="relative min-h-screen w-full flex overflow-hidden text-white font-sans">
      <div className="absolute inset-0 bg-gradient-to-br from-indigo-600 via-purple-600 to-pink-600" />
      
      <div className="relative flex w-full">
        {/* Боковая панель (Список комнат) */}
        <div className="w-72 bg-white/10 backdrop-blur-xl border-r border-white/20 flex flex-col">
          <div className="p-4 font-semibold text-lg border-b border-white/20 flex justify-between items-center cursor-pointer" onClick={() => setActiveChat(null)}>
            Go Messenger
            <button onClick={() => onNavigate("login")} className="text-sm opacity-70">Выход</button>
          </div>
          <div className="flex-1 overflow-y-auto">
            {rooms.length === 0 && <div className="p-4 text-sm opacity-50 text-center mt-4">Нет чатов</div>}
            {rooms.map((chat) => (
              <div key={chat.id} onClick={() => setActiveChat(chat.id)}
                className={`p-4 cursor-pointer transition ${activeChat === chat.id ? "bg-white/20" : "hover:bg-white/10"}`}>
                <div className="flex justify-between items-center">
                   <span>{chat.name}</span>
                   <span className="text-[9px] opacity-30">{chat.code}</span>
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Основная рабочая область */}
        <div className="flex-1 flex flex-col relative">
          {!activeChat ? (
            <div className="flex-1 flex items-center justify-center bg-black/10">
              <div className="flex gap-8">
                {/* Блок создания */}
                <div className="bg-white/10 backdrop-blur-xl border border-white/20 rounded-2xl p-6 w-80 shadow-2xl">
                  <h3 className="text-xl font-bold mb-4">Создать комнату</h3>
                  <input className="w-full mb-4 p-3 rounded-xl bg-white/10 border border-white/20 outline-none"
                    placeholder="Ник пользователя" value={inviteNick} onChange={(e) => setInviteNick(e.target.value)} />
                  <button onClick={handleCreateRoom} className="w-full p-3 bg-indigo-500 font-bold rounded-xl hover:bg-indigo-600 transition">
                    Пригласить
                  </button>
                </div>

                {/* Блок подключения */}
                <div className="bg-white/10 backdrop-blur-xl border border-white/20 rounded-2xl p-6 w-80 shadow-2xl">
                  <h3 className="text-xl font-bold mb-4">Вступить по коду</h3>
                  <input className="w-full mb-4 p-3 rounded-xl bg-white/10 border border-white/20 outline-none"
                    placeholder="Код комнаты" value={joinCode} onChange={(e) => setJoinCode(e.target.value)} />
                  <button onClick={handleJoinRoom} className="w-full p-3 bg-pink-500 font-bold rounded-xl hover:bg-pink-600 transition">
                    Подключиться
                  </button>
                </div>
              </div>
            </div>
          ) : (
            <>
              {/* Шапка чата */}
              <div className="p-4 border-b border-white/20 backdrop-blur-xl bg-white/5 flex justify-between items-center">
                <div className="flex flex-col">
                  <b className="text-lg">{rooms.find((c) => c.id === activeChat)?.name || "Чат"}</b>
                  <div className="flex gap-2 mt-1">
                    <button onClick={() => handleDeleteRoom(activeChat, "me")} className="text-[10px] uppercase bg-white/10 px-2 py-1 rounded hover:bg-orange-500">Покинуть</button>
                    <button onClick={() => handleDeleteRoom(activeChat, "all")} className="text-[10px] uppercase bg-white/10 px-2 py-1 rounded hover:bg-red-500">Удалить чат</button>
                  </div>
                </div>
                <span className="text-sm opacity-70 flex items-center gap-2">
                   🔒 Шифрование включено
                </span>
              </div>

              {/* Список сообщений */}
              <div className="flex-1 p-4 overflow-y-auto bg-black/10 flex flex-col">
                {messages.map((m, i) => (
                  <div key={i} className={`mb-3 flex flex-col ${m.isMe ? "items-end" : "items-start"}`}>
                    <span className="text-[10px] opacity-50 mb-1 px-2">{m.sender}</span>
                    <span className={`px-4 py-2 rounded-2xl max-w-[70%] break-words ${m.isMe ? "bg-indigo-500" : "bg-white/20"}`}>
                      {decryptMessage(m.text, currentRoomKey)}
                    </span>
                  </div>
                ))}
              </div>

              {/* Поле ввода */}
              <div className="p-4 bg-white/5 backdrop-blur-xl border-t border-white/20 flex gap-3">
                <input className="flex-1 p-3 rounded-xl bg-white/10 border border-white/20 outline-none"
                  value={input} onChange={(e) => setInput(e.target.value)}
                  onKeyDown={(e) => e.key === "Enter" && send()} placeholder="Ваше сообщение..." />
                <button onClick={send} className="px-6 py-3 bg-white text-indigo-600 font-bold rounded-xl hover:bg-indigo-100 transition">
                  Отправить
                </button>
              </div>
            </>
          )}

          {/* Модалка Ждуна */}
          {waitingApproval && (
            <div className="absolute inset-0 bg-black/60 backdrop-blur-sm flex items-center justify-center z-50">
              <div className="bg-gray-900 border border-white/20 rounded-3xl p-8 w-80 text-center shadow-2xl">
                <img src={zhdun} alt="waiting" className="w-32 mx-auto mb-4 animate-pulse" />
                <h3 className="text-xl font-bold mb-2">Ждем ответа...</h3>
                <p className="text-white/50 text-sm mb-6">Владелец комнаты должен подтвердить вход.</p>
                <button onClick={() => setWaitingApproval(false)} className="w-full p-2 text-white/30 hover:text-white transition">Отмена</button>
              </div>
            </div>
          )}

          {/* Модалка Уведомления (Инвайт или Запрос) */}
          {incomingRequest && (
            <div className="absolute inset-0 bg-black/60 backdrop-blur-sm flex items-center justify-center z-50">
              <div className="bg-gray-900 border border-indigo-500/50 rounded-3xl p-8 w-80 text-center shadow-2xl">
                <h3 className="text-xl font-bold mb-2">
                  {incomingRequest.type === "invite" ? "Вас пригласили!" : "Запрос на вход!"}
                </h3>
                <p className="text-white/80 mb-4">
                  От пользователя: <b>{incomingRequest.username}</b><br/>
                  Код: <b>{incomingRequest.code}</b>
                </p>
                <div className="text-4xl font-mono text-pink-400 mb-6 font-bold">
                  00:{incomingRequest.timeLeft.toString().padStart(2, '0')}
                </div>
                <div className="flex gap-3">
                  <button onClick={() => handleApprove(false)} className="flex-1 p-3 bg-white/10 rounded-xl hover:bg-red-500/50 transition">Отклонить</button>
                  <button onClick={() => handleApprove(true)} className="flex-1 p-3 bg-indigo-500 font-bold rounded-xl hover:bg-indigo-600 transition shadow-lg shadow-indigo-500/20">Принять</button>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}