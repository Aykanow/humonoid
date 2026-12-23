import subprocess
import base64

# Only the fixed script is executable. Speech text travels over stdin.
SCRIPT = r"""
$ErrorActionPreference='Stop'
$voice=New-Object -ComObject SAPI.SpVoice
$token=New-Object -ComObject SAPI.SpObjectToken
$token.SetId('HKEY_LOCAL_MACHINE\SOFTWARE\Microsoft\Speech_OneCore\Voices\Tokens\MSTTS_V110_trTR_Tolga')
$voice.Voice=$token
$text=[Text.Encoding]::UTF8.GetString([Convert]::FromBase64String([Console]::ReadLine()))
[void]$voice.Speak($text,16)
"""


class Speaker:
    def __init__(self):
        self.process = None

    def stop(self):
        if self.process and self.process.poll() is None:
            self.process.terminate()
        self.process = None

    def speak(self, text):
        self.stop()
        self.process = subprocess.Popen(
            ['powershell.exe','-NoProfile','-NonInteractive','-Command',SCRIPT],
            stdin=subprocess.PIPE, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
            creationflags=subprocess.CREATE_NO_WINDOW)
        self.process.stdin.write(base64.b64encode(text[:1000].encode()) + b'\n')
        self.process.stdin.close()
        return self.process
