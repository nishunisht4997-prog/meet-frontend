import { useRef, useState, useEffect } from "react";

export default function VideoTile({ 
  stream, 
  displayName, 
  isLocal, 
  isMuted, 
  isCameraOff, 
  isHandRaised,
  onEditName 
}) {
  const videoRef = useRef(null);
  const [isEditingName, setIsEditingName] = useState(false);
  const [tempName, setTempName] = useState(displayName);

  // Fix: Assign stream to video element when stream changes
  useEffect(() => {
    if (videoRef.current && stream) {
      videoRef.current.srcObject = stream;
    } else if (videoRef.current && !stream) {
      videoRef.current.srcObject = null;
    }
  }, [stream]);

  const handleNameEdit = () => {
    if (isEditingName && tempName.trim() && tempName !== displayName) {
      onEditName(tempName.trim());
    }
    setIsEditingName(!isEditingName);
  };

  const handleNameKeyPress = (e) => {
    if (e.key === 'Enter') {
      handleNameEdit();
    } else if (e.key === 'Escape') {
      setTempName(displayName);
      setIsEditingName(false);
    }
  };

  return (
    <div className="relative rounded-2xl overflow-hidden border border-slate-800 bg-slate-900/40">
      {/* Hand Raise Indicator */}
      {isHandRaised && (
        <div className="absolute top-4 left-4 z-10 bg-yellow-500 text-black rounded-full p-2">
          <svg className="w-5 h-5" fill="currentColor" viewBox="0 0 20 20">
            <path d="M10 12a2 2 0 100-4 2 2 0 000 4z" />
            <path fillRule="evenodd" d="M.458 10C1.732 5.943 5.522 3 10 3s8.268 2.943 9.542 7c-1.274 4.057-5.064 7-9.542 7S1.732 14.057.458 10zM14 10a4 4 0 11-8 0 4 4 0 018 0z" clipRule="evenodd" />
          </svg>
        </div>
      )}

      {/* Video Container */}
      <div className="aspect-video bg-black relative">
        {stream && !isCameraOff ? (
          <video
            ref={videoRef}
            autoPlay
            playsInline
            muted={isLocal}
            className="w-full h-full object-cover"
          />
        ) : (
          <div className="w-full h-full flex items-center justify-center bg-slate-900">
            <div className="text-center">
              <div className="text-4xl mb-2">
                {isCameraOff ? "📷" : "👤"}
              </div>
              <p className="text-slate-400">
                {isCameraOff ? "Camera is off" : "No video"}
              </p>
            </div>
          </div>
        )}

        {/* Mute Indicator */}
        {isMuted && (
          <div className="absolute bottom-4 left-4 bg-red-600 text-white rounded-full p-2">
            <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5.586 15H4a1 1 0 01-1-1v-4a1 1 0 011-1h1.586l4.707-4.707C10.923 3.663 12 4.109 12 5v14c0 .891-1.077 1.337-1.707.707L5.586 15z" />
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M17 14l2-2m0 0l2-2m-2 2l-2-2m2 2l2 2" />
            </svg>
          </div>
        )}
      </div>

      {/* Bottom Info Bar */}
      <div className="absolute bottom-0 left-0 right-0 bg-gradient-to-t from-black/80 to-transparent p-3">
        <div className="flex items-center justify-between">
          {isEditingName ? (
            <input
              type="text"
              value={tempName}
              onChange={(e) => setTempName(e.target.value)}
              onKeyDown={handleNameKeyPress}
              onBlur={handleNameEdit}
              className="bg-slate-800 text-white px-2 py-1 rounded text-sm outline-none focus:ring-2 focus:ring-indigo-500"
              autoFocus
            />
          ) : (
            <span 
              className="text-white text-sm font-medium cursor-pointer hover:text-indigo-400 transition"
              onClick={!isLocal ? undefined : handleNameEdit}
              title={isLocal ? "Click to edit name" : ""}
            >
              {displayName || "Unknown"}
            </span>
          )}
          
          {isLocal && (
            <button
              onClick={handleNameEdit}
              className="text-slate-400 hover:text-white transition"
              title="Edit name"
            >
              <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15.232 5.232l3.536 3.536m-2.036-5.036a2.5 2.5 0 113.536 3.536L6.5 21.036H3v-3.572L16.732 3.732z" />
              </svg>
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
