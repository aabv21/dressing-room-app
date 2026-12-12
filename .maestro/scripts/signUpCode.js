// Maestro's JavaScript (`runScript` in subflows/confirm-sign-up.yaml), not Node: `http`, `json`, `output`,
// EMAIL and MAILPIT_URL are its globals. Polls for the newest code; it has no timer, so pauses busy-wait.
(function () {
  var WAIT_MS = 15000;
  var PAUSE_MS = 500;

  function newestCode() {
    var messages = json(http.get(MAILPIT_URL + '/api/v1/messages').body).messages;
    var message = messages.find(function (candidate) {
      return candidate.To.some(function (to) {
        return to.Address === EMAIL;
      });
    });
    if (message === undefined) return null;
    var match = /\b\d{6}\b/.exec(json(http.get(MAILPIT_URL + '/api/v1/message/' + message.ID).body).Text);
    return match === null ? null : match[0];
  }

  // Auth can answer a beat before Mailpit has recorded the message.
  var deadline = Date.now() + WAIT_MS;
  var code = newestCode();
  while (code === null && Date.now() < deadline) {
    var resume = Date.now() + PAUSE_MS;
    while (Date.now() < resume) {
      // Nothing: the pause.
    }
    code = newestCode();
  }
  if (code === null) throw new Error('No sign-up code for ' + EMAIL + ' in Mailpit after ' + WAIT_MS / 1000 + ' s');
  output.code = code;
})();
