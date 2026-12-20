param([string]$list,[string]$view='0',[int]$width=562)
Add-Type -AssemblyName System.Drawing
$paths=$list.Split(',') | ForEach-Object {Join-Path (Get-Location) "../racing/progress/props/studio/$_-$view.jpg"}
$images=@($paths | ForEach-Object {[System.Drawing.Image]::FromFile($_)})
$height=0
for($i=0;$i -lt $images.Length;$i+=2){
$h=($images[$i].Height/$images[$i].Width)
if($i+1 -lt $images.Length){$h=[Math]::Max($h,($images[$i+1].Height/$images[$i+1].Width))}
$height+=[Math]::Ceiling($width*$h)
}
$sheet=[System.Drawing.Bitmap]::new($width*2,$height)
$g=[System.Drawing.Graphics]::FromImage($sheet)
$g.InterpolationMode=[System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
$y=0
for($i=0;$i -lt $images.Length;$i++){
$im=$images[$i]
$h=[int][Math]::Ceiling($width*$im.Height/$im.Width)
$g.DrawImage($im,[int](($i%2)*$width),[int]$y,$width,$h)
if($i%2){$y+=[Math]::Max($last,$h)}
$last=$h
$im.Dispose()
}
$sheet.Save((Join-Path (Get-Location) 'output/apex-props/review.png'))
$g.Dispose()
$sheet.Dispose()
