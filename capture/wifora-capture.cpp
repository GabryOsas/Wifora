// wifora-capture: writes the sound Windows is playing to stdout, as raw samples
// (48 kHz, stereo, 32-bit float). Windows converts from the device format for us.
// It follows the default output device and stops when Wifora closes its stdin.
#include <windows.h>

#include <audioclient.h>
#include <avrt.h>
#include <fcntl.h>
#include <io.h>
#include <mmdeviceapi.h>
#include <wrl/client.h>

#include <cstdio>
#include <string>
#include <thread>
#include <vector>

using Microsoft::WRL::ComPtr;

namespace {
constexpr WORD kChannels = 2;
constexpr DWORD kSampleRate = 48000;
constexpr WORD kFrameBytes = kChannels * sizeof(float);
constexpr REFERENCE_TIME kBuffer = 400'000;  // 40 ms, in 100 ns units
constexpr int kMaxFailures = 10;

enum class Ended { DeviceChanged, OutputClosed, Failed };

std::wstring deviceId(IMMDevice* device) {
  LPWSTR id = nullptr;
  if (!device || FAILED(device->GetId(&id))) return {};
  std::wstring result(id);
  CoTaskMemFree(id);
  return result;
}

std::wstring defaultDeviceId(IMMDeviceEnumerator* devices) {
  ComPtr<IMMDevice> device;
  devices->GetDefaultAudioEndpoint(eRender, eConsole, &device);
  return deviceId(device.Get());
}

Ended capture(IMMDeviceEnumerator* devices, HANDLE ready) {
  ComPtr<IMMDevice> device;
  ComPtr<IAudioClient> client;
  ComPtr<IAudioCaptureClient> reader;
  WAVEFORMATEX format{WAVE_FORMAT_IEEE_FLOAT, kChannels, kSampleRate, kSampleRate * kFrameBytes, kFrameBytes, 32, 0};
  constexpr DWORD flags = AUDCLNT_STREAMFLAGS_LOOPBACK | AUDCLNT_STREAMFLAGS_EVENTCALLBACK |
                          AUDCLNT_STREAMFLAGS_AUTOCONVERTPCM | AUDCLNT_STREAMFLAGS_SRC_DEFAULT_QUALITY;
  if (FAILED(devices->GetDefaultAudioEndpoint(eRender, eConsole, &device)) ||
      FAILED(device->Activate(__uuidof(IAudioClient), CLSCTX_ALL, nullptr, &client)) ||
      FAILED(client->Initialize(AUDCLNT_SHAREMODE_SHARED, flags, kBuffer, 0, &format, nullptr)) ||
      FAILED(client->SetEventHandle(ready)) || FAILED(client->GetService(IID_PPV_ARGS(&reader))) ||
      FAILED(client->Start())) {
    return Ended::Failed;
  }

  const std::wstring current = deviceId(device.Get());
  std::vector<BYTE> silence;
  ULONGLONG nextCheck = GetTickCount64() + 1000;
  for (;;) {
    WaitForSingleObject(ready, 200);
    if (GetTickCount64() >= nextCheck) {
      if (defaultDeviceId(devices) != current) return Ended::DeviceChanged;
      nextCheck = GetTickCount64() + 1000;
    }
    UINT32 waiting = 0;
    while (SUCCEEDED(reader->GetNextPacketSize(&waiting)) && waiting > 0) {
      BYTE* data = nullptr;
      UINT32 frames = 0;
      DWORD state = 0;
      if (FAILED(reader->GetBuffer(&data, &frames, &state, nullptr, nullptr))) return Ended::DeviceChanged;
      const size_t bytes = static_cast<size_t>(frames) * kFrameBytes;
      if (state & AUDCLNT_BUFFERFLAGS_SILENT) {
        silence.assign(bytes, 0);
        data = silence.data();
      }
      const bool written = fwrite(data, 1, bytes, stdout) == bytes && fflush(stdout) == 0;
      reader->ReleaseBuffer(frames);
      if (!written) return Ended::OutputClosed;
    }
    if (FAILED(client->GetCurrentPadding(&waiting))) return Ended::DeviceChanged;
  }
}
}  // namespace

int main() {
  if (FAILED(CoInitializeEx(nullptr, COINIT_MULTITHREADED))) return 1;
  // Text mode would turn every 0x0A byte of sound into 0x0D 0x0A.
  _setmode(_fileno(stdout), _O_BINARY);
  std::thread([] {
    while (getchar() != EOF) {
    }
    ExitProcess(0);
  }).detach();

  ComPtr<IMMDeviceEnumerator> devices;
  if (FAILED(CoCreateInstance(__uuidof(MMDeviceEnumerator), nullptr, CLSCTX_ALL, IID_PPV_ARGS(&devices)))) return 1;
  DWORD task = 0;
  AvSetMmThreadCharacteristicsW(L"Pro Audio", &task);
  const HANDLE ready = CreateEventW(nullptr, FALSE, FALSE, nullptr);

  for (int failures = 0; failures < kMaxFailures;) {
    const Ended ended = capture(devices.Get(), ready);
    if (ended == Ended::OutputClosed) return 0;
    failures = ended == Ended::Failed ? failures + 1 : 0;
    Sleep(ended == Ended::Failed ? 500 : 50);
  }
  fputs("No sound output available\n", stderr);
  return 1;
}
