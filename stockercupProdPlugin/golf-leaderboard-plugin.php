<?php
/**
 * Plugin Name: stockercup
 * Plugin URI: https://yoursite.com
 * Description: A WordPress plugin to display golf tournament leaderboards with admin controls for round selection.
 * Version: 1.0.0
 * Author: rcaj
 * License: GPL v2 or later
 * Text Domain: stoker-cup
 */

// Prevent direct access
if (!defined('ABSPATH')) {
    exit;
}

// Define plugin constants
define('GOLF_LEADERBOARD_PLUGIN_URL', plugin_dir_url(__FILE__));
define('GOLF_LEADERBOARD_PLUGIN_PATH', plugin_dir_path(__FILE__));

class GolfLeaderboardPlugin {
    /**
     * Default rounds used to pre-populate settings when the plugin is (re)installed.
     * Update this array if the event changes so defaults stay in sync when redeploying.
     */
    private $default_rounds = [
        ['id' => '11689361667218531999', 'name' => 'Round 1', 'date' => '2025-10-16'],
        ['id' => '11689361676989119760', 'name' => 'Round 2', 'date' => '2025-10-17'],
        ['id' => '11689361687760092433', 'name' => 'Round 3', 'date' => '2025-10-18']
    ];

    /**
     * Core default values for API credentials and selection.
     */
    private $default_core_settings = [
        'api_key'       => 'MGMlbTG_APORWozDtgXHdQ',
        'event_id'      => '11689361498110442572',
        'tournament_id' => '11689361844459289937'
    ];

    private $shortcode_used = false;
    
    public function __construct() {
        add_action('init', array($this, 'init'));
        add_action('admin_menu', array($this, 'add_admin_menu'));
        add_action('wp_enqueue_scripts', array($this, 'enqueue_frontend_scripts'));
        add_action('admin_enqueue_scripts', array($this, 'enqueue_admin_scripts'));
        add_action('wp_ajax_get_leaderboard_data', array($this, 'ajax_get_leaderboard_data'));
        add_action('wp_ajax_nopriv_get_leaderboard_data', array($this, 'ajax_get_leaderboard_data'));
        add_shortcode('golf_leaderboard', array($this, 'shortcode_display'));
        
        // Create database table on activation
        register_activation_hook(__FILE__, array($this, 'create_tables'));
    }
    
    public function init() {
        // Ensure defaults exist so the admin screen stays pre-filled after updates.
        $this->ensure_default_settings();
    }
    
    public function create_tables() {
        global $wpdb;
        
        $table_name = $wpdb->prefix . 'golf_leaderboard_settings';
        
        $charset_collate = $wpdb->get_charset_collate();
        
        $sql = "CREATE TABLE $table_name (
            id mediumint(9) NOT NULL AUTO_INCREMENT,
            setting_name varchar(100) NOT NULL,
            setting_value text NOT NULL,
            PRIMARY KEY (id),
            UNIQUE KEY setting_name (setting_name)
        ) $charset_collate;";
        
        require_once(ABSPATH . 'wp-admin/includes/upgrade.php');
        dbDelta($sql);
        
        // Insert default settings
        $this->insert_default_settings();
    }
    
    private function insert_default_settings() {
        global $wpdb;
        $table_name = $wpdb->prefix . 'golf_leaderboard_settings';
        
        foreach ($this->get_default_settings_map() as $name => $value) {
            $wpdb->replace($table_name, [
                'setting_name'  => $name,
                'setting_value' => $value
            ]);
        }
    }
    
    public function add_admin_menu() {
        add_menu_page(
            'Golf Leaderboard',
            'Golf Leaderboard',
            'manage_options',
            'golf-leaderboard',
            array($this, 'admin_page'),
            'dashicons-awards',
            30
        );
    }
    
    public function admin_page() {
        if (isset($_POST['submit'])) {
            $this->save_admin_settings();
        }
        
        $settings = $this->get_all_settings();
        ?>
        <div class="wrap">
            <h1>Golf Leaderboard Settings</h1>
            <form method="post" action="">
                <?php wp_nonce_field('golf_leaderboard_settings'); ?>
                
                <table class="form-table">
                    <tr>
                        <th scope="row">API Key</th>
                        <td>
                            <input type="text" name="api_key" value="<?php echo esc_attr($settings['api_key']); ?>" class="regular-text" />
                            <p class="description">Your Golf Genius API key</p>
                        </td>
                    </tr>
                    <tr>
                        <th scope="row">Event ID</th>
                        <td>
                            <input type="text" name="event_id" value="<?php echo esc_attr($settings['event_id']); ?>" class="regular-text" />
                            <p class="description">Golf Genius Event ID</p>
                        </td>
                    </tr>
                    <tr>
                        <th scope="row">Tournament ID</th>
                        <td>
                            <input type="text" name="tournament_id" value="<?php echo esc_attr($settings['tournament_id']); ?>" class="regular-text" />
                            <p class="description">Golf Genius Tournament ID</p>
                        </td>
                    </tr>
                    <tr>
                        <th scope="row">Select Round to Display</th>
                        <td>
                            <select name="selected_round" id="selected_round">
                                <?php
                                $rounds = json_decode($settings['available_rounds'], true);
                                foreach ($rounds as $round) {
                                    $selected = ($round['id'] == $settings['selected_round']) ? 'selected' : '';
                                    echo "<option value='{$round['id']}' {$selected}>{$round['name']} ({$round['date']})</option>";
                                }
                                ?>
                            </select>
                            <p class="description">Choose which round to display on the frontend</p>
                        </td>
                    </tr>
                </table>
                
                <h3>Manage Rounds</h3>
                <div id="rounds-container">
                    <?php
                    $rounds = json_decode($settings['available_rounds'], true);
                    foreach ($rounds as $index => $round) {
                        ?>
                        <div class="round-item" style="margin-bottom: 10px; padding: 10px; border: 1px solid #ddd;">
                            <input type="text" name="rounds[<?php echo $index; ?>][name]" value="<?php echo esc_attr($round['name']); ?>" placeholder="Round Name" />
                            <input type="text" name="rounds[<?php echo $index; ?>][id]" value="<?php echo esc_attr($round['id']); ?>" placeholder="Round ID" />
                            <input type="date" name="rounds[<?php echo $index; ?>][date]" value="<?php echo esc_attr($round['date']); ?>" />
                            <button type="button" class="button remove-round">Remove</button>
                        </div>
                        <?php
                    }
                    ?>
                </div>
                <button type="button" id="add-round" class="button">Add Round</button>
                
                <?php submit_button(); ?>
            </form>
            
            <h3>Shortcode Usage</h3>
            <p>Use the following shortcode to display the leaderboard:</p>
            <code>[golf_leaderboard]</code>
        </div>
        
        <script>
        jQuery(document).ready(function($) {
            let roundIndex = <?php echo count($rounds); ?>;
            
            $('#add-round').click(function() {
                const roundHtml = `
                    <div class="round-item" style="margin-bottom: 10px; padding: 10px; border: 1px solid #ddd;">
                        <input type="text" name="rounds[${roundIndex}][name]" placeholder="Round Name" />
                        <input type="text" name="rounds[${roundIndex}][id]" placeholder="Round ID" />
                        <input type="date" name="rounds[${roundIndex}][date]" />
                        <button type="button" class="button remove-round">Remove</button>
                    </div>
                `;
                $('#rounds-container').append(roundHtml);
                roundIndex++;
            });
            
            $(document).on('click', '.remove-round', function() {
                $(this).closest('.round-item').remove();
            });
        });
        </script>
        <?php
    }
    
    private function save_admin_settings() {
        if (!wp_verify_nonce($_POST['_wpnonce'], 'golf_leaderboard_settings')) {
            return;
        }
        
        global $wpdb;
        $table_name = $wpdb->prefix . 'golf_leaderboard_settings';
        
        // Save basic settings
        $settings = ['api_key', 'event_id', 'tournament_id', 'selected_round'];
        foreach ($settings as $setting) {
            if (isset($_POST[$setting])) {
                $wpdb->replace($table_name, [
                    'setting_name' => $setting,
                    'setting_value' => sanitize_text_field($_POST[$setting])
                ]);
            }
        }
        
        // Save rounds
        if (isset($_POST['rounds'])) {
            $rounds = [];
            foreach ($_POST['rounds'] as $round) {
                if (!empty($round['name']) && !empty($round['id'])) {
                    $rounds[] = [
                        'name' => sanitize_text_field($round['name']),
                        'id' => sanitize_text_field($round['id']),
                        'date' => sanitize_text_field($round['date'])
                    ];
                }
            }
            
            $wpdb->replace($table_name, [
                'setting_name' => 'available_rounds',
                'setting_value' => json_encode($rounds)
            ]);
        }
        
        echo '<div class="notice notice-success"><p>Settings saved successfully!</p></div>';
    }
    
    private function get_setting($name) {
        global $wpdb;
        $table_name = $wpdb->prefix . 'golf_leaderboard_settings';
        
        $result = $wpdb->get_var($wpdb->prepare(
            "SELECT setting_value FROM $table_name WHERE setting_name = %s",
            $name
        ));
        
        return $result;
    }
    
    private function get_all_settings() {
        global $wpdb;
        $table_name = $wpdb->prefix . 'golf_leaderboard_settings';
        
        $this->ensure_default_settings();

        $results = $wpdb->get_results("SELECT setting_name, setting_value FROM $table_name", ARRAY_A);

        $settings = [];
        foreach ($results as $result) {
            $settings[$result['setting_name']] = $result['setting_value'];
        }

        // Merge any missing defaults without overwriting user-provided values
        foreach ($this->get_default_settings_map() as $name => $value) {
            if (!array_key_exists($name, $settings) || $settings[$name] === '' || $settings[$name] === null) {
                $settings[$name] = $value;
            }
        }

        return $settings;
    }

    /**
     * Ensure any missing settings rows are re-created with defaults.
     */
    private function ensure_default_settings() {
        global $wpdb;
        $table_name = $wpdb->prefix . 'golf_leaderboard_settings';

        // Bail if the table hasn't been created yet
        $table_exists = $wpdb->get_var($wpdb->prepare('SHOW TABLES LIKE %s', $table_name));
        if ($table_exists !== $table_name) {
            return;
        }

        $current = $wpdb->get_results("SELECT setting_name, setting_value FROM $table_name", OBJECT_K);
        $defaults = $this->get_default_settings_map();

        foreach ($defaults as $name => $value) {
            if (!isset($current[$name]) || $current[$name]->setting_value === '' || $current[$name]->setting_value === null) {
                $wpdb->replace($table_name, [
                    'setting_name'  => $name,
                    'setting_value' => $value
                ]);
            }
        }
    }

    /**
     * Helper to get the default settings as `setting_name => value` pairs.
     */
    private function get_default_settings_map() {
        $defaults = $this->default_core_settings;
        $defaults['available_rounds'] = wp_json_encode($this->default_rounds);
        
        $last_round = !empty($this->default_rounds) ? end($this->default_rounds) : null;
        $defaults['selected_round'] = (is_array($last_round) && isset($last_round['id'])) ? $last_round['id'] : '';
        if (!empty($this->default_rounds)) {
            reset($this->default_rounds);
        }

        return $defaults;
    }
    
    public function enqueue_frontend_scripts() {
        // Cargar scripts siempre, pero el JS será inteligente sobre cuándo ejecutarse
        // Archivo de debugging temporal
        wp_enqueue_script('golf-debug', GOLF_LEADERBOARD_PLUGIN_URL . 'debug-info.js', [], '1.0.0', false);
        
        // Use file modification time for asset versioning so browsers reload
        // only when files actually change (better than time() for production).
        $css_file = GOLF_LEADERBOARD_PLUGIN_PATH . 'assets/frontend.css';
        $js_file = GOLF_LEADERBOARD_PLUGIN_PATH . 'assets/frontend.js';
        if (file_exists($css_file) || file_exists($js_file)) {
            $version = 0;
            if (file_exists($css_file)) $version = max($version, filemtime($css_file));
            if (file_exists($js_file)) $version = max($version, filemtime($js_file));
            // ensure we have a sane fallback
            if (!$version) $version = '1.0.0';
        } else {
            // fallback to time() if files not present for some reason
            $version = time();
        }

        wp_enqueue_script('golf-leaderboard-js', GOLF_LEADERBOARD_PLUGIN_URL . 'assets/frontend.js', ['jquery'], $version, true);
        wp_enqueue_style('golf-leaderboard-css', GOLF_LEADERBOARD_PLUGIN_URL . 'assets/frontend.css', [], $version);
        
        // Inject @font-face rules pointing to self-hosted fonts under assets/fonts/
        $font_base = GOLF_LEADERBOARD_PLUGIN_URL . 'assets/fonts/';
        $inline_font_css = "@font-face {\n" .
            "  font-family: 'GSC-Roboto';\n" .
            "  src: url('" . $font_base . "roboto-regular.woff2') format('woff2');\n" .
            "  font-weight: 400;\n" .
            "  font-style: normal;\n" .
            "  font-display: swap;\n" .
            "}\n" .
            "@font-face {\n" .
            "  font-family: 'GSC-Roboto';\n" .
            "  src: url('" . $font_base . "roboto-medium.woff2') format('woff2');\n" .
            "  font-weight: 500;\n" .
            "  font-style: normal;\n" .
            "  font-display: swap;\n" .
            "}\n" .
            "@font-face {\n" .
            "  font-family: 'GSC-Roboto';\n" .
            "  src: url('" . $font_base . "roboto-bold.woff2') format('woff2');\n" .
            "  font-weight: 700;\n" .
            "  font-style: normal;\n" .
            "  font-display: swap;\n" .
            "}\n";

        wp_add_inline_style('golf-leaderboard-css', $inline_font_css);
        
        // Forzar estilos de tabla limpia
        $inline_table_css = "
        .golf-leaderboard-list, .leaderboard-list { gap: 0 !important; }
        .golf-leaderboard-card, .leaderboard-card { 
            box-shadow: none !important; 
            border-radius: 0 !important; 
            border-bottom: 1px solid #e0e0e0 !important;
            margin: 0 !important;
        }
        .golf-leaderboard-card:first-child, .leaderboard-card:first-child { 
            border-top: 1px solid #e0e0e0 !important; 
        }
        .golf-leaderboard-card:hover, .leaderboard-card:hover { 
            background-color: #f8f9fa !important;
            box-shadow: none !important;
        }
        .card-content { 
            border-radius: 0 !important; 
            box-shadow: none !important; 
        }
        ";
        wp_add_inline_style('golf-leaderboard-css', $inline_table_css);
        
        wp_localize_script('golf-leaderboard-js', 'golfLeaderboard', [
            'ajax_url' => admin_url('admin-ajax.php'),
            'nonce' => wp_create_nonce('golf_leaderboard_nonce'),
            'debug' => true
        ]);
    }
    
    public function enqueue_admin_scripts($hook) {
        if ($hook !== 'toplevel_page_golf-leaderboard') {
            return;
        }
        wp_enqueue_script('jquery');
    }
    
    public function ajax_get_leaderboard_data() {
        check_ajax_referer('golf_leaderboard_nonce', 'nonce');
        
        $settings = $this->get_all_settings();
        $selected_round = $settings['selected_round'];
        
        $api_key = $settings['api_key'];
        $event_id = $settings['event_id'];
        $tournament_id = $settings['tournament_id'];
        
        $tournament_url = "https://www.golfgenius.com/api_v2/{$api_key}/events/{$event_id}/rounds/{$selected_round}/tournaments/{$tournament_id}";
        $roster_url = "https://www.golfgenius.com/api_v2/{$api_key}/master_roster?photo=true";
        
        $tournament_data = $this->get_json($tournament_url);
        $roster_data = $this->get_json($roster_url);
        
        if (!$tournament_data || !$roster_data) {
            wp_die('Error fetching data');
        }
        
        $photo_map = [];
        $debug_photos = [];
        
        foreach ($roster_data as $entry) {
            $member = $entry['member'];
            $card_id = isset($member['member_card_id']) ? number_format($member['member_card_id'], 0, '', '') : null;
            
            // Check multiple possible photo locations
            $photo = null;
            if (isset($member['custom_fields']['photo'])) {
                $photo = $member['custom_fields']['photo'];
            } elseif (isset($member['photo'])) {
                $photo = $member['photo'];
            } elseif (isset($member['photo_url'])) {
                $photo = $member['photo_url'];
            }
            
            $debug_photos[] = [
                'card_id' => $card_id,
                'name' => $member['name'] ?? 'Unknown',
                'photo' => $photo,
                'custom_fields' => $member['custom_fields'] ?? null,
                'has_photo_field' => isset($member['custom_fields']['photo']),
                'photo_valid' => $photo ? filter_var($photo, FILTER_VALIDATE_URL) : false
            ];
            
            if ($card_id && $photo && filter_var($photo, FILTER_VALIDATE_URL)) {
                $photo_map[strval($card_id)] = $photo;
            }
        }
        
        $processed_results = [];
        foreach ($tournament_data['event']['scopes'][0]['aggregates'] as $player) {
            $member_card_id = number_format($player['member_cards'][0]['member_card_id'], 0, '', '');
            $processed_results[] = [
                'member_card_id' => $member_card_id,
                'position' => $player['position'],
                'name' => $player['name'],
                'total' => $player['total'],
                'score' => $player['score'],
                'rounds' => $player['rounds'],
                'has_photo' => isset($photo_map[$member_card_id]),
                'photo_url' => $photo_map[$member_card_id] ?? null
            ];
        }
        
        wp_send_json([
            'results' => $processed_results,
            'roster' => $photo_map,
            'debug' => [
                'total_roster_entries' => count($roster_data),
                'photos_found' => count($photo_map),
                'tournament_players' => count($processed_results),
                'photo_debug' => array_slice($debug_photos, 0, 5), // First 5 entries for debugging
                'roster_sample' => isset($roster_data[0]) ? $roster_data[0] : null
            ]
        ]);
    }
    
    private function get_json($url) {
        $response = wp_remote_get($url, [
            'headers' => ['Content-Type' => 'application/json'],
            'timeout' => 30
        ]);
        
        if (is_wp_error($response)) {
            return null;
        }
        
        $body = wp_remote_retrieve_body($response);
        return json_decode($body, true);
    }
    
    public function shortcode_display($atts) {
        // Debug: Verificar si el shortcode se está ejecutando
        error_log('[GOLF PLUGIN] Shortcode ejecutándose - ID único generado');
        
        $atts = shortcode_atts([], $atts, 'golf_leaderboard');
        
        // Generate unique ID for this shortcode instance
        $unique_id = 'golf-leaderboard-' . uniqid();
        
        error_log('[GOLF PLUGIN] Generando HTML para shortcode con ID: ' . $unique_id);
        
        ob_start();
        ?>
        <!-- GOLF LEADERBOARD DEBUG: Shortcode renderizado correctamente -->
        <div class="golf-leaderboard-container" id="<?php echo $unique_id; ?>">
            <div class="golf-leaderboard-stack">
                <div id="golf-loader" class="golf-loader"></div>
                <div id="golf-leaderboard-list" class="golf-leaderboard-list"></div>
            </div>
        </div>
        <?php
        $output = ob_get_clean();
        error_log('[GOLF PLUGIN] HTML generado, longitud: ' . strlen($output));
        return $output;
    }
}

// Initialize the plugin
new GolfLeaderboardPlugin();
?>
