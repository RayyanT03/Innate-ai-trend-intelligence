"use client";

import { useState, useEffect } from "react";

const STATUS_MESSAGES = [
  "Analyzing trends...",
  "Generating insights...",
  "Building report...",
  "Validating data...",
  "Finalizing content...",
];

export default function GenerationProgress() {
  const [elapsed, setElapsed] = useState(0);
  const [messageIndex, setMessageIndex] = useState(0);
  const [fading, setFading] = useState(false);

  useEffect(() => {
    const startTime = Date.now();
    const timer = setInterval(() => {
      setElapsed(Math.floor((Date.now() - startTime) / 1000));
    }, 1000);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    const cycle = setInterval(() => {
      setFading(true);
      setTimeout(() => {
        setMessageIndex((prev) => (prev + 1) % STATUS_MESSAGES.length);
        setFading(false);
      }, 300);
    }, 3000);
    return () => clearInterval(cycle);
  }, []);

  return (
    <div className="flex items-center gap-3" data-testid="generation-progress">
      <div className="w-2 h-2 rounded-full bg-primary animate-pulse" data-testid="pulsing-dot" />
      <span
        className={`text-[10px] uppercase font-bold tracking-widest text-gray-400 transition-opacity duration-300 ${
          fading ? "opacity-0" : "opacity-100"
        }`}
        data-testid="status-message"
      >
        {STATUS_MESSAGES[messageIndex]}
      </span>
      <span className="text-[10px] uppercase font-bold tracking-widest text-gray-300" data-testid="elapsed-timer">
        {elapsed}s
      </span>
    </div>
  );
}
