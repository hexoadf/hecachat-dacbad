require('dotenv').config();
const nodemailer = require('nodemailer');

const transporter = nodemailer.createTransport({
  service: 'gmail',
  auth: {
    user: process.env.GMAIL_USER,
    pass: (process.env.GMAIL_APP_PASSWORD || '').replace(/\s/g, '')
  }
});

async function sendOTP(email, otp) {
  const mailOptions = {
    from: `"HexaChat" <${process.env.GMAIL_USER}>`,
    to: email,
    subject: 'HexaChat - Verify Your Email',
    html: `
      <div style="font-family:Arial,sans-serif;max-width:500px;margin:0 auto;padding:30px;background:#06121d;color:#fff;border-radius:16px;">
        <h1 style="color:#00bcd4;text-align:center;">HexaChat</h1>
        <p style="text-align:center;color:#aaa;">Your verification code is:</p>
        <div style="text-align:center;margin:30px 0;">
          <span style="font-size:36px;font-weight:bold;letter-spacing:8px;color:#00bcd4;background:#0d3b4f;padding:15px 30px;border-radius:12px;">${otp}</span>
        </div>
        <p style="text-align:center;color:#888;font-size:13px;">This code expires in 10 minutes. Do not share it with anyone.</p>
      </div>
    `
  };
  return transporter.sendMail(mailOptions);
}

module.exports = { sendOTP, transporter };
