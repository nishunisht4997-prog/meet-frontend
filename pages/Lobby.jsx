import { useEffect, useRef, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { socket } from "../src/lib/socket";
import { stopMediaStream } from "../src/lib/webrtc";

export default function Lobby() {
  const { roomId } = useParams();
  const navigate = useNavigate();
  
  const videoRef = useRef(null);
  const streamRef = useRef(null);
  
  const [displayName, setDisplayName] = useState("");
  const [micEnabled, setMicEnabled] = useState(true);
  const [camEnabled, setCamEnabled] = useState(true);
  const [isLoading, setIsLoading] = useState(false);

  async function startPreview() {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ 
        video: camEnabled, 
        audio: micEnabled 
      });
      streamRef.current = stream;
      
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
      }
    } catch (error) {
      console.error("Failed to access media devices:", error);
    }
  }

  function stopPreview() {
    if (streamRef.current) {
      stopMediaStream(streamRef.current);
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
  }

  async function toggleMic() {
    const newMicState = !micEnabled;
    setMicEnabled(newMicState);
    
    if (streamRef.current) {
      for (const track of streamRef.current.getAudioTracks()) {
        track.enabled = newMicState;
      }
    }
  }

  async function toggleCamera() {
    const newCamState = !camEnabled;
    setCamEnabled(newCamState);
    
    if (streamRef.current) {
      for (const track of streamRef.current.getVideoTracks()) {
        track.enabled = newCamState;
      }
    }
  }

  async function joinMeeting() {
    if (!displayName.trim()) {
      alert("Please enter your display name");
      return;
    }

    setIsLoading(true);
    
    // Stop preview stream
    stopPreview();
    
    // Navigate to room with lobby state
    navigate(`/room/${roomId}`, { 
      state: { 
        displayName: displayName.trim(),
        micEnabled,
        camEnabled
      } 
    });
  }

  useEffect(() => {
    startPreview();
    
    return () => {
      stopPreview();
    };
  }, []);

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 flex items-center justify-center p-6">
      <div className="w-full max-w-4xl">
        <div className="text-center mb-8">
          <h1 className="text-3xl font-semibold mb-2">Ready to join?</h1>
          <p className="text-slate-400">Room: <span className="font-mono">{roomId}</span></p>
        </div>

        <div className="grid lg:grid-cols-2 gap-8">
          {/* Video Preview */}
          <div className="space-y-4">
            <div className="rounded-2xl overflow-hidden border border-slate-800 bg-slate-900/40">
              <div className="aspect-video bg-black relative">
                <video
                  ref={videoRef}
                  autoPlay
                  playsInline
                  muted
                  className="w-full h-full object-cover"
                />
                {!camEnabled && (
                  <div className="absolute inset-0 flex items-center justify-center bg-slate-900">
                    <div className="text-center">
                      <div className="text-4xl mb-2">📷</div>
                      <p className="text-slate-400">Camera is off</p>
                    </div>
                  </div>
                )}
              </div>
            </div>

            {/* Media Controls */}
            <div className="flex gap-3 justify-center">
              <button
                onClick={toggleMic}
                className={`rounded-full p-4 transition ${
                  micEnabled 
                    ? "bg-slate-800 hover:bg-slate-700 text-slate-300" 
                    : "bg-red-600 hover:bg-red-500 text-white"
                }`}
                title={micEnabled ? "Mute microphone" : "Unmute microphone"}
              >
                {micEnabled ? (
                  <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 11a7 7 0 01-7 7m0 0a7 7 0 01-7-7m7 7v4m0 0H8m4 0h4m-4-8a3 3 0 01-3-3V5a3 3 0 116 0v6a3 3 0 01-3 3z" />
                  </svg>
                ) : (
                  <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5.586 15H4a1 1 0 01-1-1v-4a1 1 0 011-1h1.586l4.707-4.707C10.923 3.663 12 4.109 12 5v14c0 .891-1.077 1.337-1.707.707L5.586 15z" />
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M17 14l2-2m0 0l2-2m-2 2l-2-2m2 2l2 2" />
                  </svg>
                )}
              </button>

              <button
                onClick={toggleCamera}
                className={`rounded-full p-4 transition ${
                  camEnabled 
                    ? "bg-slate-800 hover:bg-slate-700 text-slate-300" 
                    : "bg-red-600 hover:bg-red-500 text-white"
                }`}
                title={camEnabled ? "Turn off camera" : "Turn on camera"}
              >
                {camEnabled ? (
                  <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 10l4.553-2.276A1 1 0 0121 8.618v6.764a1 1 0 01-1.447.894L15 14M5 18h8a2 2 0 002-2V8a2 2 0 00-2-2H5a2 2 0 00-2 2v8a2 2 0 002 2z" />
                  </svg>
                ) : (
                  <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M18.364 18.364A9 9 0 005.636 5.636m12.728 12.728A9 9 0 015.636 5.636m12.728 12.728L5.636 5.636" />
                  </svg>
                )}
              </button>
            </div>
          </div>

          {/* Join Form */}
          <div className="space-y-6">
            <div>
              <label htmlFor="displayName" className="block text-sm font-medium text-slate-300 mb-2">
                Your display name
              </label>
              <input
                id="displayName"
                type="text"
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                placeholder="Enter your name"
                className="w-full rounded-xl bg-slate-900/60 border border-slate-800 px-4 py-3 outline-none focus:ring-2 focus:ring-indigo-500 text-slate-100 placeholder-slate-500"
                maxLength={50}
              />
              <p className="text-xs text-slate-500 mt-1">
                This name will be shown to other participants
              </p>
            </div>

            <div className="space-y-3">
              <div className="flex items-center gap-3 text-sm">
                <div className={`w-2 h-2 rounded-full ${micEnabled ? 'bg-green-500' : 'bg-red-500'}`} />
                <span>Microphone is {micEnabled ? 'on' : 'off'}</span>
              </div>
              <div className="flex items-center gap-3 text-sm">
                <div className={`w-2 h-2 rounded-full ${camEnabled ? 'bg-green-500' : 'bg-red-500'}`} />
                <span>Camera is {camEnabled ? 'on' : 'off'}</span>
              </div>
            </div>

            <div className="pt-4 space-y-3">
              <button
                onClick={joinMeeting}
                disabled={!displayName.trim() || isLoading}
                className="w-full rounded-xl bg-indigo-600 hover:bg-indigo-500 disabled:bg-slate-700 disabled:text-slate-500 transition px-6 py-3 font-medium text-lg"
              >
                {isLoading ? "Joining..." : "Join now"}
              </button>

              <button
                onClick={() => navigate("/")}
                className="w-full rounded-xl bg-slate-800 hover:bg-slate-700 transition px-6 py-3 font-medium"
              >
                Back
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
