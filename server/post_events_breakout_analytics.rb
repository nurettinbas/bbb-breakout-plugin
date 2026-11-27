# frozen_string_literal: true

# bbb-breakout-plugin: analytics for breakout rooms.
#
# Stock BigBlueButton (post_events_analytics_callback.rb) only sends analytics when the meeting's own
# events.xml has the "analytics-callback-url" meta. bbb-web never copies meta_* parameters to breakout
# rooms, so breakout rooms are skipped. This script handles exactly those rooms: it reads the parent
# meeting's analytics-callback-url (from redis while the parent still runs, else from the parent's
# events.xml) and posts the breakout room's data to "<that url>/breakout/<breakout internal id>".
# Corpitall stores it as its own row linked to the parent meeting (MeetingAnalyticsController@storeBreakout).
#
# Install on the BBB server next to the stock script:
#   cp post_events_breakout_analytics.rb /usr/local/bigbluebutton/core/scripts/post_events/
#   chmod 0755 /usr/local/bigbluebutton/core/scripts/post_events/post_events_breakout_analytics.rb
# Log: /var/log/bigbluebutton/post_events_breakout_analytics.log
# Non-breakout meetings are ignored, so the stock script keeps handling main meetings.

require '../../core/lib/recordandplayback'
require 'bbbevents'
require 'java_properties'
require 'jwt'
require 'net/http'
require 'optparse'
require 'json'
require 'yaml'

require File.expand_path('../../../lib/recordandplayback', __FILE__)

logger = Logger.new(File.open('/var/log/bigbluebutton/post_events_breakout_analytics.log', File::WRONLY | File::APPEND | File::CREAT), 'weekly')
logger.level = Logger::INFO
BigBlueButton.logger = logger

options = {}
OptionParser.new do |opts|
  opts.banner = 'Usage: ruby post_events/post_events_breakout_analytics.rb -m <meeting_id>'
  opts.on('-m', '--meeting-id MEETING_ID', 'meeting_id (required)') { |m| options[:meeting_id] = m }
end.parse!
raise 'Missing required -m option.' if options[:meeting_id].nil?

def safe_id(value, label)
  id = value.to_s
  raise "#{label} is invalid" unless id.match?(/\A[A-Za-z0-9._-]{1,200}\z/)
  id
end

meeting_id = safe_id(options[:meeting_id], 'meeting_id')
props = YAML.safe_load(File.open('../../core/scripts/bigbluebutton.yml'))
events_dir = props['events_dir']
meeting_events_dir = "#{events_dir}/#{meeting_id}"

def xml_attr(node, *names)
  return nil if node.nil?
  names.each do |name|
    value = node.attributes[name]&.content
    return value unless value.nil? || value.strip.empty?
  end
  nil
end

# Parent meta: redis while the parent is running, else its archived events.xml.
def parent_metadata(props, events_dir, parent_id)
  begin
    redis = BigBlueButton::RedisWrapper.new(props['redis_host'], props['redis_port'], props['redis_password'])
    meta = redis.metadata_for(parent_id)
    return meta if meta.is_a?(Hash) && !meta.empty?
  rescue => e
    BigBlueButton.logger.info("redis lookup failed: #{e}")
  end
  path = "#{events_dir}/#{parent_id}/events.xml"
  return {} unless File.exist?(path)
  doc = File.open(path, 'r') { |io| Nokogiri::XML(io) }
  node = doc.at_xpath('/recording/metadata')
  return {} if node.nil?
  node.attributes.transform_values(&:content)
end

def bbb_secret
  props = JavaProperties::Properties.new('/usr/share/bbb-web/WEB-INF/classes/bigbluebutton.properties')
  override = '/etc/bigbluebutton/bbb-web.properties'
  JavaProperties::Properties.new(override).each { |key, value| props[key] = value } if File.file?(override)
  props[:securitySalt]
end

def post_json(url, secret, payload)
  destination = BigBlueButton::CallbackDestination.check(url, policy: BigBlueButton::CallbackDestination.policy_from_bbb_web)
  unless destination.admitted?
    BigBlueButton::CallbackDestination.log_refusal(destination)
    return
  end
  token = JWT.encode({ exp: Time.now.to_i + 24 * 3600 }, secret, 'HS512', { typ: 'JWT' })
  request = Net::HTTP::Post.new(destination.uri.request_uri, {
    'Content-Type' => 'application/json',
    'Authorization' => "Bearer #{token}",
    'User-Agent' => 'BigBlueButton Breakout Analytics Callback'
  })
  request.body = payload.to_json
  response = BigBlueButton::CallbackDestination.post(destination, request)
  BigBlueButton.logger.info("POST #{destination.uri.path} -> #{response.code}")
end

BigBlueButton.logger.info("Breakout analytics for [#{meeting_id}] starts")
begin
  events_xml_path = "#{meeting_events_dir}/events.xml"
  raise 'events.xml file is missing' unless File.exist?(events_xml_path)

  events_xml = File.open(events_xml_path, 'r') { |io| Nokogiri::XML(io) }
  metadata = events_xml.at_xpath('/recording/metadata')
  breakout = events_xml.at_xpath('/recording/breakout')
  is_breakout = xml_attr(metadata, 'isBreakout').to_s.downcase == 'true' || !breakout.nil?
  if !is_breakout
    BigBlueButton.logger.info('not a breakout room, skipped')
  elsif !xml_attr(metadata, 'analytics-callback-url').nil?
    BigBlueButton.logger.info('breakout already has its own analytics-callback-url, skipped')
  else
    parent_id = safe_id(xml_attr(breakout, 'parentMeetingId', 'parentId'), 'parent meeting id')

    parent_meta = parent_metadata(props, events_dir, parent_id)
    parent_url = parent_meta['analytics-callback-url'].to_s.strip
    parent_external = parent_meta['meetingId'].to_s.strip
    if parent_url.empty? || parent_external.empty?
      BigBlueButton.logger.info("parent #{parent_id} has no analytics-callback-url, skipped")
    else
      data_json_path = "#{meeting_events_dir}/breakout_data.json"
      File.open(data_json_path, 'w') { |f| f.write(BBBEvents.parse(events_xml_path).to_json) }
      data = JSON.parse(File.read(data_json_path))
      (data['metadata'] || {}).delete_if { |key, _| key.to_s.start_with?('gl_') || key.to_s == 'meeting_id' }
      data.delete('meeting_id')
      (data['attendees'] || []).each { |attendee| attendee.delete('id') }

      payload = {
        version: '1.0',
        parent_meeting_id: parent_external,
        internal_meeting_id: meeting_id,
        breakout: {
          name: xml_attr(metadata, 'meetingName').to_s,
          sequence: xml_attr(breakout, 'sequence').to_i,
          parent_internal_meeting_id: parent_id
        },
        data: data
      }
      payload.deep_transform_keys! do |key|
        k = key.to_s.underscore rescue key
        k.to_sym rescue key
      end
      post_json("#{parent_url.sub(%r{/+\z}, '')}/breakout/#{meeting_id}", bbb_secret, payload)
    end
  end
rescue => e
  BigBlueButton.logger.info("Rescued: #{e}")
end
BigBlueButton.logger.info("Breakout analytics for [#{meeting_id}] ends")
exit 0
