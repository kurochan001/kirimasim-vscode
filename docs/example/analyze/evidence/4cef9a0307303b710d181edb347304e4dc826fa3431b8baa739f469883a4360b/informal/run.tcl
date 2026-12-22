analyze -sv12 design.sv
elaborate -top fsm -disable_auto_bbox
clock clk
reset -none
set_engines informal-bmc
set_prove_cache off
puts "KF_ASSERT [get_property_list -include {type assert}]"
puts "KF_ASSUME [get_property_list -include {type assume}]"
puts "KF_COVER [get_property_list -include {type cover}]"
puts "KF_ALL [get_property_list]"
set kf_legal [check_assumptions -depth 2]
puts "KF_LEGAL $kf_legal"
if {$kf_legal == 0} {
  puts "KF_PROBE [assert -name kf_sample0 -bound 1 {1'b0}]"
} else {
  puts "KF_PROBE "
}
prove -all -time_limit 3s -total_time_limit 25s -bound 2
report -detail
