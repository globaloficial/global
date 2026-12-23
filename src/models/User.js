const { Schema, model } = require('mongoose');

const userSchema = new Schema(
  {
    userId: { type: String, required: true, unique: true },
    staff: { type: Boolean, default: false },
    badges: { type: [String], default: [] },
    badgesPorPlataforma: { fluxer: [String], discord: [String], stoat: [String] },
    ordem: [String],
    cores: { discord: Number, fluxer: Number, stoat: Number },
    selectedBadge: { type: String, default: null },
  },
  { timestamps: true }
);

module.exports = model('User', userSchema);
