import { useEffect, useMemo, useRef, useState } from "react";
import { useLocation, useNavigate, useParams } from "react-router-dom";
import { socket } from "../src/lib/socket";
import { RTC_CONFIGURATION, stopMediaStream } from "../src/lib/webrtc";
import ControlBar from "../components/ControlBar";
import VideoTile from "../components/VideoTile";

function randomUserId() {
  return Math.random().toString(36).slice(2, 10);
}

function getOrCreateUserId() {
  const existing = sessionStorage.getItem("gmc_userId");
  if (existing) return existing;
  const id = randomUserId();
  sessionStorage.setItem("gmc_userId", id);
  return id;
}

export default function Room() {
  const { roomId } = useParams();
  const navigate = useNavigate();
  const location = useLocation();

  const userId = useMemo(() => location.state?.userId || getOrCreateUserId(), [location.state]);
  const lobbyState = location.state || {};
  
  const [displayName, setDisplayName] = useState(lobbyState.displayName || `User ${userId.slice(-4)}`);
  const [micEnabled, setMicEnabled] = useState(lobbyState.micEnabled !== false);
  const [camEnabled, setCamEnabled] = useState(lobbyState.camEnabled !== false);
  const [isScreenSharing, setIsScreenSharing] = useState(false);
  const [isHandRaised, setIsHandRaised] = useState(false);
  
  const localVideoRef = useRef(null);
  const localStreamRef = useRef(null);
  const screenStreamRef = useRef(null);
  
  // socketId -> { userId, stream, displayName, isMuted, isCameraOff, isHandRaised }
  const [remotePeers, setRemotePeers] = useState([]);

  // socketId -> RTCPeerConnection
  const peerConnectionsRef = useRef(new Map());
  
  // For polite/impolite negotiation
  const isPolite = useRef(true);

  function upsertRemoteStream(socketId, payload) {
    setRemotePeers((prev) => {
      const next = [...prev];
      const idx = next.findIndex((p) => p.socketId === socketId);
      const item = { socketId, ...payload };
      if (idx === -1) next.push(item);
      else next[idx] = { ...next[idx], ...item };
      return next;
    });
  }

  function removeRemote(socketId) {
    setRemotePeers((prev) => prev.filter((p) => p.socketId !== socketId));
  }

  async function ensureLocalMedia() {
    if (localStreamRef.current) return localStreamRef.current;

    const stream = await navigator.mediaDevices.getUserMedia({ 
      video: camEnabled, 
      audio: micEnabled 
    });
    localStreamRef.current = stream;

    if (localVideoRef.current) {
      localVideoRef.current.srcObject = stream;
    }

    return stream;
  }

  async function startScreenShare() {
    try {
      const screenStream = await navigator.mediaDevices.getDisplayMedia({ 
        video: true, 
        audio: true 
      });
      
      screenStreamRef.current = screenStream;
      
      // Replace video track in all peer connections
      for (const [remoteSocketId, pc] of peerConnectionsRef.current.entries()) {
        const videoSender = pc.getSenders().find(s => 
          s.track && s.track.kind === 'video'
        );
        if (videoSender) {
          await videoSender.replaceTrack(screenStream.getVideoTracks()[0]);
        }
      }
      
      // Update local video
      if (localVideoRef.current) {
        localVideoRef.current.srcObject = screenStream;
      }
      
      setIsScreenSharing(true);
      
      // Notify others
      socket.emit("user:screen-share", { isSharing: true });
      
      // Handle screen share end
      screenStream.getVideoTracks()[0].onended = stopScreenShare;
      
    } catch (error) {
      // Screen share failed or was cancelled
    }
  }

  async function stopScreenShare() {
    if (!screenStreamRef.current) return;
    
    stopMediaStream(screenStreamRef.current);
    screenStreamRef.current = null;
    
    // Restore camera track in all peer connections
    const localStream = await ensureLocalMedia();
    const cameraTrack = localStream.getVideoTracks()[0];
    
    for (const [remoteSocketId, pc] of peerConnectionsRef.current.entries()) {
      const videoSender = pc.getSenders().find(s => 
        s.track && s.track.kind === 'video'
      );
      if (videoSender && cameraTrack) {
        await videoSender.replaceTrack(cameraTrack);
      }
    }
    
    // Restore local video
    if (localVideoRef.current) {
      localVideoRef.current.srcObject = localStream;
    }
    
    setIsScreenSharing(false);
    
    // Notify others
    socket.emit("user:screen-share", { isSharing: false });
  }

  async function createPeerConnection(remoteSocketId) {
    const existing = peerConnectionsRef.current.get(remoteSocketId);
    if (existing) return existing;

    const pc = new RTCPeerConnection(RTC_CONFIGURATION);
    peerConnectionsRef.current.set(remoteSocketId, pc);

    const localStream = await ensureLocalMedia();
    // Add tracks properly
    localStream.getTracks().forEach(track => {
      pc.addTrack(track, localStream);
    });

    pc.onicecandidate = (event) => {
      if (!event.candidate) return;
      socket.emit("webrtc:ice-candidate", {
        to: remoteSocketId,
        from: socket.id,
        candidate: event.candidate
      });
    };

    pc.ontrack = (event) => {
      if (event.streams && event.streams[0]) {
        upsertRemoteStream(remoteSocketId, { stream: event.streams[0] });
      }
    };

    pc.onconnectionstatechange = () => {
      const state = pc.connectionState;
      if (state === "failed" || state === "disconnected" || state === "closed") {
        // Auto-recovery for failed connections
        if (state === "failed") {
          setTimeout(() => {
            if (peerConnectionsRef.current.has(remoteSocketId)) {
              closePeer(remoteSocketId);
              callUser(remoteSocketId);
            }
          }, 1000);
        }
      }
    };


    return pc;
  }

  async function callUser(remoteSocketId) {
    let pc = peerConnectionsRef.current.get(remoteSocketId);
    
    // If connection doesn't exist, create it
    if (!pc) {
      pc = await createPeerConnection(remoteSocketId);
    }
    
    // Wait a bit for connection to stabilize if needed
    let attempts = 0;
    while (pc.signalingState !== 'stable' && attempts < 5) {
      await new Promise(resolve => setTimeout(resolve, 100));
      attempts++;
    }
    
    // If still not stable, recreate the connection
    if (pc.signalingState !== 'stable') {
      closePeer(remoteSocketId);
      pc = await createPeerConnection(remoteSocketId);
    }
    
    try {
      const offer = await pc.createOffer();
      await pc.setLocalDescription(offer);

      socket.emit("webrtc:offer", {
        to: remoteSocketId,
        from: socket.id,
        sdp: offer
      });
    } catch (error) {
      // If offer creation fails, try recreating the connection
      closePeer(remoteSocketId);
      pc = await createPeerConnection(remoteSocketId);
      // Retry once
      try {
        const retryOffer = await pc.createOffer();
        await pc.setLocalDescription(retryOffer);
        socket.emit("webrtc:offer", {
          to: remoteSocketId,
          from: socket.id,
          sdp: retryOffer
        });
      } catch (retryError) {
        // Retry failed
      }
    }
  }

  async function handleOffer({ from, sdp }) {
    let pc = peerConnectionsRef.current.get(from);
    
    // Create connection if it doesn't exist
    if (!pc) {
      pc = await createPeerConnection(from);
    }
    
    // Polite/impolite negotiation
    const polite = isPolite.current;
    
    try {
      if (pc.signalingState === "stable") {
        // Stable state, we can accept the offer
        await pc.setRemoteDescription(new RTCSessionDescription(sdp));
        const answer = await pc.createAnswer();
        await pc.setLocalDescription(answer);

        socket.emit("webrtc:answer", {
          to: from,
          from: socket.id,
          sdp: answer
        });
      } else if (pc.signalingState === "have-local-offer") {
        if (polite) {
          // We're polite, so we'll roll back our offer and accept theirs
          await pc.setRemoteDescription(new RTCSessionDescription(sdp));
          const answer = await pc.createAnswer();
          await pc.setLocalDescription(answer);

          socket.emit("webrtc:answer", {
            to: from,
            from: socket.id,
            sdp: answer
          });
        } else {
          // We're impolite, so we ignore their offer
        }
      } else if (pc.signalingState === "have-remote-offer") {
        // Already have an offer, ignore this one
      } else {
        // Unexpected state, try to reset
        closePeer(from);
        pc = await createPeerConnection(from);
        await pc.setRemoteDescription(new RTCSessionDescription(sdp));
        const answer = await pc.createAnswer();
        await pc.setLocalDescription(answer);

        socket.emit("webrtc:answer", {
          to: from,
          from: socket.id,
          sdp: answer
        });
      }
    } catch (error) {
      // Try to recover by recreating the connection
      closePeer(from);
      pc = await createPeerConnection(from);
      try {
        await pc.setRemoteDescription(new RTCSessionDescription(sdp));
        const answer = await pc.createAnswer();
        await pc.setLocalDescription(answer);
        socket.emit("webrtc:answer", {
          to: from,
          from: socket.id,
          sdp: answer
        });
      } catch (retryError) {
        // Retry failed
      }
    }
  }

  async function handleAnswer({ from, sdp }) {
    const pc = peerConnectionsRef.current.get(from);
    if (!pc) {
      return;
    }
    
    // Only set remote description if we have a local offer
    if (pc.signalingState !== 'have-local-offer') {
      // If we're in stable state, we might have missed the offer, try to recreate
      if (pc.signalingState === 'stable') {
        closePeer(from);
        // Don't recreate here, let the other side initiate
      }
      return;
    }
    
    try {
      await pc.setRemoteDescription(new RTCSessionDescription(sdp));
    } catch (error) {
      // Try to recover by recreating the connection
      closePeer(from);
      // Let the other side know we need a new offer by not recreating immediately
    }
  }

  async function handleIceCandidate({ from, candidate }) {
    const pc = peerConnectionsRef.current.get(from);
    if (!pc) return;
    try {
      await pc.addIceCandidate(new RTCIceCandidate(candidate));
    } catch {
      // ignore
    }
  }

  function closePeer(remoteSocketId) {
    const pc = peerConnectionsRef.current.get(remoteSocketId);
    if (pc) {
      pc.ontrack = null;
      pc.onicecandidate = null;
      pc.close();
    }
    peerConnectionsRef.current.delete(remoteSocketId);
    removeRemote(remoteSocketId);
  }

  async function joinRoom() {
    if (!socket.connected) socket.connect();

    await ensureLocalMedia();

    socket.emit("room:join", { roomId, userId, displayName }, (ack) => {
      if (!ack?.ok) {
        // fallback
      }
    });
  }

  function leaveRoom() {
    socket.emit("room:leave");

    for (const [remoteSocketId] of peerConnectionsRef.current.entries()) {
      closePeer(remoteSocketId);
    }

    stopMediaStream(localStreamRef.current);
    stopMediaStream(screenStreamRef.current);
    localStreamRef.current = null;
    screenStreamRef.current = null;

    socket.disconnect();
    navigate("/");
  }

  function toggleMic() {
    const newMicState = !micEnabled;
    setMicEnabled(newMicState);
    
    const stream = localStreamRef.current;
    if (stream) {
      for (const track of stream.getAudioTracks()) {
        track.enabled = newMicState;
      }
    }
    
    socket.emit("user:toggle-mic", { isMuted: !newMicState });
  }

  function toggleCamera() {
    const newCamState = !camEnabled;
    setCamEnabled(newCamState);
    
    const stream = localStreamRef.current;
    if (stream) {
      for (const track of stream.getVideoTracks()) {
        track.enabled = newCamState;
      }
    }
    
    socket.emit("user:toggle-video", { isCameraOff: !newCamState });
  }

  function toggleScreenShare() {
    if (isScreenSharing) {
      stopScreenShare();
    } else {
      startScreenShare();
    }
  }

  function toggleHand() {
    const newHandState = !isHandRaised;
    setIsHandRaised(newHandState);
    socket.emit("user:raise-hand", { isRaised: newHandState });
  }

  function updateDisplayName(newName) {
    setDisplayName(newName);
    socket.emit("user:update-name", { displayName: newName });
  }

  useEffect(() => {
    let mounted = true;

    // Clean up any existing listeners first
    socket.off("room:users");
    socket.off("user:joined");
    socket.off("user:left");
    socket.off("user:toggle-mic");
    socket.off("user:toggle-video");
    socket.off("user:update-name");
    socket.off("user:raise-hand");
    socket.off("webrtc:offer");
    socket.off("webrtc:answer");
    socket.off("webrtc:ice-candidate");

    joinRoom();

    function onRoomUsers({ users }) {
      // existing users: I should call them
      for (const u of users) {
        if (!mounted) return;
        // Create peer connection and start offer
        callUser(u.socketId);
      }
    }

    function onUserJoined({ socketId: remoteSocketId, user }) {
      if (!remoteSocketId) return;
      // New user joined: they will call me, so do nothing.
      // (If you want both sides to initiate, you'd need polite/impolite negotiation.)
      if (user) {
        upsertRemoteStream(remoteSocketId, { 
          displayName: user.displayName,
          isMuted: user.isMuted,
          isCameraOff: user.isCameraOff,
          isHandRaised: user.isHandRaised
        });
      }
    }

    function onUserLeft({ socketId: remoteSocketId }) {
      if (!remoteSocketId) return;
      closePeer(remoteSocketId);
    }

    function onUserToggleMic({ socketId: remoteSocketId, isMuted }) {
      if (!remoteSocketId) return;
      upsertRemoteStream(remoteSocketId, { isMuted });
    }

    function onUserToggleVideo({ socketId: remoteSocketId, isCameraOff }) {
      if (!remoteSocketId) return;
      upsertRemoteStream(remoteSocketId, { isCameraOff });
    }

    function onUserUpdateName({ socketId: remoteSocketId, displayName }) {
      if (!remoteSocketId) return;
      upsertRemoteStream(remoteSocketId, { displayName });
    }

    function onUserRaiseHand({ socketId: remoteSocketId, isRaised }) {
      if (!remoteSocketId) return;
      upsertRemoteStream(remoteSocketId, { isHandRaised: isRaised });
    }

    // Add event listeners
    socket.on("room:users", onRoomUsers);
    socket.on("user:joined", onUserJoined);
    socket.on("user:left", onUserLeft);
    socket.on("user:toggle-mic", onUserToggleMic);
    socket.on("user:toggle-video", onUserToggleVideo);
    socket.on("user:update-name", onUserUpdateName);
    socket.on("user:raise-hand", onUserRaiseHand);
    socket.on("webrtc:offer", handleOffer);
    socket.on("webrtc:answer", handleAnswer);
    socket.on("webrtc:ice-candidate", handleIceCandidate);

    return () => {
      mounted = false;

      // Clean up event listeners
      socket.off("room:users", onRoomUsers);
      socket.off("user:joined", onUserJoined);
      socket.off("user:left", onUserLeft);
      socket.off("user:toggle-mic", onUserToggleMic);
      socket.off("user:toggle-video", onUserToggleVideo);
      socket.off("user:update-name", onUserUpdateName);
      socket.off("user:raise-hand", onUserRaiseHand);
      socket.off("webrtc:offer", handleOffer);
      socket.off("webrtc:answer", handleAnswer);
      socket.off("webrtc:ice-candidate", handleIceCandidate);

      // If user refreshes, treat it as leaving.
      try {
        socket.emit("room:leave");
      } catch {
        // ignore
      }

      for (const [remoteSocketId] of peerConnectionsRef.current.entries()) {
        closePeer(remoteSocketId);
      }

      stopMediaStream(localStreamRef.current);
      stopMediaStream(screenStreamRef.current);
      localStreamRef.current = null;
      screenStreamRef.current = null;

      if (socket.connected) socket.disconnect();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [roomId]);

  useEffect(() => {
    // Apply mic/cam toggles
    const stream = localStreamRef.current;
    if (!stream) return;
    for (const track of stream.getAudioTracks()) track.enabled = micEnabled;
    for (const track of stream.getVideoTracks()) track.enabled = camEnabled;
  }, [micEnabled, camEnabled]);

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 flex flex-col">
      <header className="px-6 py-4 border-b border-slate-800 flex items-center justify-between">
        <div>
          <div className="text-sm text-slate-400">Room</div>
          <div className="font-mono text-lg">{roomId}</div>
        </div>
        <div className="text-xs text-slate-400">
          You: <span className="font-mono">{socket.connected ? socket.id : "connecting..."}</span>
        </div>
      </header>

      <main className="flex-1 p-6 pb-24">
        <div className="grid gap-4" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(300px, 1fr))" }}>
          <VideoTile
            stream={localStreamRef.current || screenStreamRef.current}
            displayName={displayName}
            isLocal={true}
            isMuted={!micEnabled}
            isCameraOff={!camEnabled && !isScreenSharing}
            isHandRaised={isHandRaised}
            onEditName={updateDisplayName}
          />

          {remotePeers.map((p) => (
            <VideoTile
              key={p.socketId}
              stream={p.stream}
              displayName={p.displayName || `User ${p.userId?.slice(-4)}`}
              isLocal={false}
              isMuted={p.isMuted}
              isCameraOff={p.isCameraOff}
              isHandRaised={p.isHandRaised}
              onEditName={() => {}} // Remote users can't edit other names
            />
          ))}
        </div>
      </main>

      <ControlBar
        micEnabled={micEnabled}
        camEnabled={camEnabled}
        isScreenSharing={isScreenSharing}
        isHandRaised={isHandRaised}
        onToggleMic={toggleMic}
        onToggleCamera={toggleCamera}
        onToggleScreenShare={toggleScreenShare}
        onToggleHand={toggleHand}
        onLeaveCall={leaveRoom}
      />
    </div>
  );
}
