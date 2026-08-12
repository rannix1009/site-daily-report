Pod::Spec.new do |s|
  s.name = 'SiteDailyReportAudioRoute'
  s.version = '1.0.0'
  s.summary = 'iOS speaker routing for site-daily-report.'
  s.description = 'Forces text-to-speech audio through the iPhone speaker.'
  s.homepage = 'https://example.com/site-daily-report'
  s.license = { type: 'MIT' }
  s.author = 'site-daily-report'
  s.platforms = { ios: '15.1' }
  s.swift_version = '5.9'
  s.source = { git: 'https://example.com/site-daily-report.git' }
  s.static_framework = true

  s.dependency 'ExpoModulesCore'
  s.source_files = '**/*.{h,m,swift}'
  s.pod_target_xcconfig = {
    'DEFINES_MODULE' => 'YES',
    'SWIFT_COMPILATION_MODE' => 'wholemodule'
  }
end
