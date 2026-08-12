import AVFAudio
import ExpoModulesCore

public class SiteDailyReportAudioRouteModule: Module {
  public func definition() -> ModuleDefinition {
    Name("SiteDailyReportAudioRoute")

    AsyncFunction("forceSpeakerAsync") {
      let session = AVAudioSession.sharedInstance()

      try session.setCategory(
        .playAndRecord,
        mode: .spokenAudio,
        options: [.defaultToSpeaker, .allowBluetooth, .allowBluetoothA2DP]
      )
      try session.overrideOutputAudioPort(.speaker)
      try session.setActive(true)
    }.runOnQueue(.main)
  }
}
