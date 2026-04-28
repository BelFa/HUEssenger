import { useState } from "react";

export default function RegisterPage({ onNavigate, onRegisterSuccess }) {
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  const handleRegister = async () => {
    setError("");

    if (password !== confirm) {
      setError("Пароли не совпадают");
      return;
    }

    setLoading(true);
    try {
      const response = await fetch("http://localhost:8080/register", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username, password }),
      });

      if (response.ok) {
        // После регистрации сразу логиним пользователя
        const userData = await response.json();
        if (onRegisterSuccess) onRegisterSuccess(userData);
        onNavigate("login"); 
      } else {
        setError("Ошибка регистрации: возможно, ник занят");
      }
    } catch (err) {
      setError("Сервер недоступен");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', height: '100vh', background: '#1a1a1a', color: 'white', fontFamily: 'sans-serif' }}>
      <div style={{ background: '#2a2a2a', padding: '2rem', borderRadius: '12px', boxShadow: '0 4px 15px rgba(0,0,0,0.5)', display: 'flex', flexDirection: 'column', gap: '15px', width: '300px' }}>
        <h2 style={{ textAlign: 'center', marginBottom: '10px' }}>Регистрация</h2>
        
        {error && <p style={{ color: '#ff4d4d', fontSize: '14px', textAlign: 'center', margin: 0 }}>{error}</p>}
        
        <input 
          style={{ padding: '10px', borderRadius: '6px', border: '1px solid #444', background: '#333', color: 'white' }} 
          placeholder="Никнейм" 
          value={username} 
          onChange={e => setUsername(e.target.value)} 
        />
        <input 
          style={{ padding: '10px', borderRadius: '6px', border: '1px solid #444', background: '#333', color: 'white' }} 
          type="password" 
          placeholder="Пароль" 
          value={password} 
          onChange={e => setPassword(e.target.value)} 
        />
        <input 
          style={{ padding: '10px', borderRadius: '6px', border: '1px solid #444', background: '#333', color: 'white' }} 
          type="password" 
          placeholder="Повторите пароль" 
          value={confirm} 
          onChange={e => setConfirm(e.target.value)} 
        />
        
        <button 
          style={{ padding: '10px', borderRadius: '6px', border: 'none', background: '#5d5fef', color: 'white', cursor: 'pointer', fontWeight: 'bold', opacity: loading ? 0.5 : 1 }} 
          onClick={handleRegister}
          disabled={loading}
        >
          {loading ? "Создание..." : "Зарегистрироваться"}
        </button>
        
        <p 
          style={{ fontSize: '12px', textAlign: 'center', cursor: 'pointer', color: '#aaa', marginTop: '10px' }} 
          onClick={() => onNavigate("login")}
        >
          Уже есть аккаунт? Войти
        </p>
      </div>
    </div>
  );
}