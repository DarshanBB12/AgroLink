const mongoose = require("mongoose");

let listenersAttached = false;

const connectDB = async (uri = process.env.MONGO_URI) => {
  if (!uri) {
    throw new Error("MongoDB connection URI is missing");
  }
  if (!listenersAttached) {
    listenersAttached = true;
    mongoose.connection.on("error", (err) => {
      console.error("[MongoDB] Connection error:", err.message);
    });
    mongoose.connection.on("disconnected", () => {
      if (process.env.NODE_ENV !== "test") {
        console.warn("[MongoDB] Disconnected. Mongoose will attempt to reconnect automatically.");
      }
    });
    mongoose.connection.on("reconnected", () => {
      console.log("[MongoDB] Reconnected successfully.");
    });
  }

  const conn = await mongoose.connect(uri, {
    serverSelectionTimeoutMS: 8000,
    socketTimeoutMS: 45000,
  });
  console.log(`MongoDB connected: ${conn.connection.host}`);
  return conn;
};

module.exports = connectDB;
