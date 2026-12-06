export function createMockSender() {
  const recorded = [];
  return {
    record(message) {
      if (!message || message.status !== "recorded" || !message.sentAt) {
        throw new Error("Mock sender only records messages that have been sent.");
      }
      const copy = structuredClone(message);
      recorded.push(copy);
      return structuredClone(copy);
    },
    recorded() {
      return structuredClone(recorded);
    },
    clear() {
      recorded.length = 0;
    },
  };
}
