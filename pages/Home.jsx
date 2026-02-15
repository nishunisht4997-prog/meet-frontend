import { useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { socket } from "../src/lib/socket";

function randomUserId() {
  return Math.random().toString(36).slice(2, 10);
}

export default function Home() {
  const navigate = useNavigate();
  const [roomId, setRoomId] = useState("");

  const userId = useMemo(() => {
    const existing = sessionStorage.getItem("gmc_userId");
    if (existing) return existing;
    const id = randomUserId();
    sessionStorage.setItem("gmc_userId", id);
    return id;
  }, []);

  function onCreateRoom() {
    if (!socket.connected) socket.connect();
    socket.emit("room:create", ({ roomId: newRoomId }) => {
      if (!newRoomId) return;
      navigate(`/lobby/${newRoomId}`);
    });
  }

  function onJoinRoom(e) {
    e.preventDefault();
    const trimmed = roomId.trim();
    if (!trimmed) return;
    navigate(`/lobby/${trimmed}`);
  }

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 flex items-center justify-center p-6">
      <div className="w-full max-w-xl rounded-2xl border border-slate-800 bg-slate-900/60 p-6 shadow-xl">
        <div className="mb-6">
          <h1 className="text-2xl font-semibold">Google Meet Clone</h1>
          <p className="text-slate-300 mt-1">Create a room or join with a Room ID.</p>
        </div>

        <div className="grid gap-4">
          <button
            onClick={onCreateRoom}
            className="w-full rounded-xl bg-indigo-600 hover:bg-indigo-500 transition px-4 py-3 font-medium"
          >
            Create Room
          </button>

          <form onSubmit={onJoinRoom} className="grid gap-3">
            <input
              value={roomId}
              onChange={(e) => setRoomId(e.target.value)}
              placeholder="Enter Room ID"
              className="w-full rounded-xl bg-slate-950/60 border border-slate-800 px-4 py-3 outline-none focus:ring-2 focus:ring-indigo-500"
            />
            <button
              type="submit"
              className="w-full rounded-xl bg-slate-800 hover:bg-slate-700 transition px-4 py-3 font-medium"
            >
              Join Room
            </button>
          </form>

          <div className="text-xs text-slate-400 mt-2">
            Your user id: <span className="font-mono">{userId}</span>
          </div>
        </div>
      </div>
    </div>
  );
}
