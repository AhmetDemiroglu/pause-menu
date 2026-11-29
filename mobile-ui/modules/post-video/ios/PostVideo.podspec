Pod::Spec.new do |s|
  s.name           = 'PostVideo'
  s.version        = '1.0.0'
  s.summary        = 'Trims and compresses post videos on the device'
  s.description    = 'Trims and compresses post videos on the device'
  s.license        = 'MIT'
  s.author         = 'Pause Menu'
  s.homepage       = 'https://pausemenu.app'
  s.platforms      = { :ios => '15.1' }
  s.swift_version  = '5.9'
  s.source         = { :path => '.' }
  s.static_framework = true

  s.dependency 'ExpoModulesCore'
  s.frameworks = 'AVFoundation', 'CoreMedia', 'UIKit'

  s.pod_target_xcconfig = {
    'DEFINES_MODULE' => 'YES',
    'SWIFT_COMPILATION_MODE' => 'wholemodule'
  }
  s.source_files = '**/*.swift'
end
