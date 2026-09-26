// A throwaway SMTP server for QA. Accepts every message and appends it to tests/mail.log.
//
// Registration deletes the user and returns 500 if the verification mail fails to send, so
// without something listening on the SMTP port you cannot create an account locally — and
// pointing QA at the real Gmail account would send real mail to made-up addresses.
//
//   npm run qa:mail            # listens on 127.0.0.1:1025
//
// Then start the server with EMAIL_HOST=127.0.0.1 EMAIL_PORT=1025 (npm run qa:server does).
const net = require('net');
const fs = require('fs');
const path = require('path');

const PORT = Number(process.env.QA_SMTP_PORT) || 1025;
const LOG = process.env.QA_MAIL_LOG || path.join(__dirname, 'mail.log');

net.createServer(sock => {
  let inData = false;
  let buf = '';
  sock.write('220 qa-sink ESMTP\r\n');

  sock.on('data', d => {
    const s = d.toString();

    if (inData) {
      buf += s;
      if (buf.includes('\r\n.\r\n')) {
        inData = false;
        fs.appendFileSync(LOG, `\n===== MESSAGE ${new Date().toISOString()} =====\n${buf}`);
        buf = '';
        sock.write('250 OK queued\r\n');
      }
      return;
    }

    for (const line of s.split('\r\n').filter(Boolean)) {
      const cmd = line.slice(0, 4).toUpperCase();
      if (cmd === 'EHLO' || cmd === 'HELO') sock.write('250-qa-sink\r\n250 AUTH PLAIN LOGIN\r\n');
      else if (cmd === 'AUTH') sock.write('235 OK\r\n');
      else if (cmd === 'DATA') { inData = true; sock.write('354 Send it\r\n'); }
      else if (cmd === 'QUIT') { sock.write('221 Bye\r\n'); sock.end(); }
      else sock.write('250 OK\r\n');
    }
  });

  sock.on('error', () => { /* a client hanging up mid-conversation is normal here */ });
}).listen(PORT, '127.0.0.1', () => console.log(`SMTP sink on 127.0.0.1:${PORT}, writing to ${LOG}`));
