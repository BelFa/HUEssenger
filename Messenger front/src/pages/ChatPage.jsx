import { useState, useRef, useEffect } from "react";
import zhdun from "../assets/zhdun.png";

export default function ChatPage({ onNavigate, currentUser }) {
  const [activeChat, setActiveChat] = useState(null); // null = Лобби
  const [messages, setMessages] = useState([]);
  const [input, setInput] = useState("");
  
  // Состояния Лобби
  const [inviteNick, setInviteNick] = useState("");
  const [joinCode, setJoinCode] = useState("");
  
  // Состояния заявок
  const [waitingApproval, setWaitingApproval] = useState(false);
  const [incomingRequest, setIncomingRequest] = useState(null); // { username: "Ivan", code: "123", timeLeft: 30 }

  // В реальном приложении это будет подгружаться через fetch('/rooms?user_id=...')
  const [rooms, setRooms] = useState([]);

  const wsRef = useRef(null);
  const myNick = currentUser?.username || "Guest";

  useEffect(() => {
    // Подключаемся к WebSocket. 
    // Внимание: теперь мы не передаем token комнаты при старте, мы подключаемся к "глобальному" сокету для уведомлений
    const ws = new WebSocket(`ws://localhost:8080/ws?user_id=${currentUser.id}`);
    wsRef.current = ws;

    ws.onmessage = (event) => {
      const data = JSON.parse(event.data);
      
      // Обработка обычных сообщений
      if (data.type === "message" && data.chat_id === activeChat) {
        setMessages((prev) => [...prev, { sender: data.sender, text: data.text, isMe: data.sender === myNick }]);
      }
      
      // Обработка входящей заявки (для создателя комнаты)
      if (data.type === "incoming_request") {
        setIncomingRequest({ username: data.requester_nick, code: data.room_code, timeLeft: 30 });
      }

      // Обработка ответа на вашу заявку
      if (data.type === "join_approved") {
        setWaitingApproval(false);
        alert("Заявка одобрена!");
        // Здесь должен быть fetch для обновления списка комнат
      }
      
      if (data.type === "join_rejected") {
        setWaitingApproval(false);
        alert("В доступе отказано или время истекло.");
      }
    };

    return () => ws.close();
  }, [currentUser.id, activeChat, myNick]);

  // Таймер для входящей заявки на клиенте (визуальный)
  useEffect(() => {
    let timer;
    if (incomingRequest && incomingRequest.timeLeft > 0) {
      timer = setTimeout(() => {
        setIncomingRequest(prev => ({ ...prev, timeLeft: prev.timeLeft - 1 }));
      }, 1000);
    } else if (incomingRequest && incomingRequest.timeLeft === 0) {
      setIncomingRequest(null); // Прячем окно, если время вышло
    }
    return () => clearTimeout(timer);
  }, [incomingRequest]);

  const handleCreateRoom = () => {
    if (!inviteNick.trim()) return;
    // Здесь должен быть POST запрос на сервер: fetch('/create-room', { method: 'POST', body: { target: inviteNick } })
    console.log("Создаем комнату с пользователем:", inviteNick);
    alert(`Запрос на создание комнаты с ${inviteNick} отправлен на сервер`);
    setInviteNick("");
  };

  const handleJoinRoom = () => {
    if (!joinCode.trim() || !wsRef.current) return;
    // Отправляем запрос через WS
    wsRef.current.send(JSON.stringify({ type: "join_request", code: joinCode }));
    setWaitingApproval(true);
  };

  const handleApprove = (isApproved) => {
    if (!wsRef.current || !incomingRequest) return;
    wsRef.current.send(JSON.stringify({ 
      type: isApproved ? "approve_join" : "reject_join", 
      requester_nick: incomingRequest.username,
      code: incomingRequest.code 
    }));
    setIncomingRequest(null);
  };

  const send = () => {
    if (!input.trim() || !wsRef.current || !activeChat) return;
    wsRef.current.send(JSON.stringify({ type: "message", chat_id: activeChat, text: input }));
    setInput("");
  };

  return (
    <div className="relative min-h-screen w-full flex overflow-hidden text-white font-sans">
      {/* Ваш оригинальный фиолетовый/розовый фон */}
      <div className="absolute inset-0 bg-gradient-to-br from-indigo-600 via-purple-600 to-pink-600" />
      <div className="absolute top-[-100px] left-[-100px] w-[400px] h-[400px] bg-pink-500 opacity-30 blur-3xl rounded-full" />
      <div className="absolute bottom-[-120px] right-[-120px] w-[400px] h-[400px] bg-indigo-500 opacity-30 blur-3xl rounded-full" />

      <div className="relative flex w-full">
        {/* Sidebar */}
        <div className="w-72 bg-white/10 backdrop-blur-xl border-r border-white/20 flex flex-col">
          <div className="p-4 font-semibold text-lg border-b border-white/20 flex justify-between items-center cursor-pointer hover:bg-white/10 transition" onClick={() => setActiveChat(null)}>
            Messenger
            <button onClick={() => onNavigate("login")} className="text-sm opacity-70 hover:opacity-100">Выход</button>
          </div>
          <div className="flex-1 overflow-y-auto">
            {rooms.length === 0 && <div className="p-4 text-sm opacity-50 text-center mt-4">У вас пока нет чатов</div>}
            {rooms.map((chat) => (
              <div key={chat.id} onClick={() => setActiveChat(chat.id)}
                className={`p-4 cursor-pointer transition ${activeChat === chat.id ? "bg-white/20" : "hover:bg-white/10"}`}>
                {chat.name}
              </div>
            ))}
          </div>
        </div>

        {/* Main Content Area */}
        <div className="flex-1 flex flex-col relative">
          
          {/* ЕСЛИ ЧАТ НЕ ВЫБРАН -> ПОКАЗЫВАЕМ ЛОББИ */}
          {!activeChat ? (
            <div className="flex-1 flex items-center justify-center bg-black/10">
              <div className="flex gap-8">
                {/* Карточка создания комнаты */}
                <div className="bg-white/10 backdrop-blur-xl border border-white/20 rounded-2xl p-6 w-80 shadow-2xl">
                  <h3 className="text-xl font-bold mb-4">Создать комнату</h3>
                  <p className="text-sm opacity-70 mb-4">Введите ник пользователя, чтобы начать с ним переписку.</p>
                  <input
                    className="w-full mb-4 p-3 rounded-xl bg-white/10 border border-white/20 outline-none"
                    placeholder="Ник приглашенного"
                    value={inviteNick}
                    onChange={(e) => setInviteNick(e.target.value)}
                  />
                  <button onClick={handleCreateRoom} className="w-full p-3 bg-indigo-500 font-bold rounded-xl hover:bg-indigo-600 transition">
                    Создать
                  </button>
                </div>

                {/* Карточка подключения */}
                <div className="bg-white/10 backdrop-blur-xl border border-white/20 rounded-2xl p-6 w-80 shadow-2xl">
                  <h3 className="text-xl font-bold mb-4">Подключиться</h3>
                  <p className="text-sm opacity-70 mb-4">Введите секретный код комнаты для отправки заявки.</p>
                  <input
                    className="w-full mb-4 p-3 rounded-xl bg-white/10 border border-white/20 outline-none"
                    placeholder="Код комнаты"
                    value={joinCode}
                    onChange={(e) => setJoinCode(e.target.value)}
                  />
                  <button onClick={handleJoinRoom} className="w-full p-3 bg-pink-500 font-bold rounded-xl hover:bg-pink-600 transition">
                    Подключиться
                  </button>
                </div>
              </div>
            </div>
          ) : (
            /* ЕСЛИ ЧАТ ВЫБРАН -> ПОКАЗЫВАЕМ ПЕРЕПИСКУ */
            <>
              <div className="p-4 border-b border-white/20 backdrop-blur-xl bg-white/5 flex justify-between items-center">
                <b>{rooms.find(c => c.id === activeChat)?.name}</b>
                <span className="text-sm opacity-70">Вы зашли как: {myNick}</span>
              </div>

              <div className="flex-1 p-4 overflow-y-auto bg-black/10">
                {messages.map((m, i) => (
                  <div key={i} className={`mb-3 ${m.isMe ? "text-right" : "text-left"}`}>
                    {!m.isMe && <div className="text-xs opacity-50 mb-1">{m.sender}</div>}
                    <span className={`px-4 py-2 rounded-2xl inline-block max-w-[70%] ${
                      m.isMe ? "bg-indigo-500 text-white" : "bg-white/20 backdrop-blur-md"
                    }`}>
                      {m.text}
                    </span>
                  </div>
                ))}
              </div>

              <div className="p-4 bg-white/5 backdrop-blur-xl border-t border-white/20 flex gap-3">
                <input
                  className="flex-1 p-3 rounded-xl bg-white/10 border border-white/20 outline-none placeholder-white/40"
                  value={input}
                  onChange={(e) => setInput(e.target.value)}
                  onKeyDown={(e) => e.key === "Enter" && send()}
                  placeholder="Напишите сообщение..."
                />
                <button onClick={send} className="px-6 py-3 bg-white text-indigo-600 font-bold rounded-xl hover:bg-opacity-90">
                  Отправить
                </button>
              </div>
            </>
          )}

          {/* Модальное окно ОЖИДАНИЯ ОДОБРЕНИЯ (для того, кто подключается) */}
          {waitingApproval && (
            <div className="absolute inset-0 bg-black/60 backdrop-blur-sm flex items-center justify-center z-50">
              <div className="bg-gray-900 border border-white/20 rounded-3xl p-8 w-80 text-center shadow-2xl">
                <img src={zhdun} alt="waiting" className="w-32 mx-auto mb-4 animate-pulse" />
                <h3 className="text-xl font-bold mb-2">Ожидание...</h3>
                <p className="text-white/50 text-sm mb-6">Создатель комнаты принимает решение. У него есть 30 секунд.</p>
                <button onClick={() => setWaitingApproval(false)} className="w-full p-2 text-white/50 hover:text-white">Отмена</button>
              </div>
            </div>
          )}

          {/* Модальное окно ВХОДЯЩЕЙ ЗАЯВКИ (для создателя) */}
          {incomingRequest && (
            <div className="absolute inset-0 bg-black/60 backdrop-blur-sm flex items-center justify-center z-50">
              <div className="bg-gray-900 border border-indigo-500/50 rounded-3xl p-8 w-80 text-center shadow-[0_0_30px_rgba(99,102,241,0.3)]">
                <h3 className="text-xl font-bold mb-2">Новая заявка!</h3>
                <p className="text-white/80 mb-4">Пользователь <b>{incomingRequest.username}</b> хочет присоединиться к чату.</p>
                
                {/* Визуальный таймер */}
                <div className="text-4xl font-mono text-pink-400 mb-6 font-bold">
                  00:{incomingRequest.timeLeft.toString().padStart(2, '0')}
                </div>

                <div className="flex gap-3">
                  <button onClick={() => handleApprove(false)} className="flex-1 p-3 bg-white/10 rounded-xl hover:bg-red-500/50 transition">
                    Отклонить
                  </button>
                  <button onClick={() => handleApprove(true)} className="flex-1 p-3 bg-indigo-500 font-bold rounded-xl hover:bg-indigo-600 transition">
                    Принять
                  </button>
                </div>
              </div>
            </div>
          )}

        </div>
      </div>
    </div>
  );
}