# One VPC, one public subnet, an internet gateway, no NAT and no paid endpoints (AC-012-16).
variable "cidr" {
  type    = string
  default = "10.42.0.0/24"
}

data "aws_availability_zones" "this" {
  state = "available"
}

resource "aws_vpc" "this" {
  cidr_block           = var.cidr
  enable_dns_support   = true
  enable_dns_hostnames = true
  tags                 = { Name = "hhd" }
}

resource "aws_default_security_group" "this" {
  vpc_id = aws_vpc.this.id
}

resource "aws_internet_gateway" "this" {
  vpc_id = aws_vpc.this.id
}

resource "aws_subnet" "public" {
  vpc_id                  = aws_vpc.this.id
  cidr_block              = var.cidr
  availability_zone       = data.aws_availability_zones.this.names[0]
  map_public_ip_on_launch = false
  tags                    = { Name = "hhd-public" }
}

resource "aws_route_table" "public" {
  vpc_id = aws_vpc.this.id
  route {
    cidr_block = "0.0.0.0/0"
    gateway_id = aws_internet_gateway.this.id
  }
}

resource "aws_route_table_association" "public" {
  subnet_id      = aws_subnet.public.id
  route_table_id = aws_route_table.public.id
}

output "vpc_id" { value = aws_vpc.this.id }
output "subnet_id" { value = aws_subnet.public.id }
output "availability_zone" { value = aws_subnet.public.availability_zone }
output "route_table_routes" { value = aws_route_table.public.route }
output "default_sg_ingress" { value = coalesce(aws_default_security_group.this.ingress, toset([])) }
output "default_sg_egress" { value = coalesce(aws_default_security_group.this.egress, toset([])) }
